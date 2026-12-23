"""Owner-scoped, deterministic, local intelligent search for Vault documents.

Searches titles, categories, specific document types, and useful extracted
field names/values with normalised case-insensitive matching. Excludes internal
metadata, dismissed fields, and transaction receipts. No external AI services.
"""
import re
import unicodedata
from datetime import date

from app.services.document_categories import PENDING_CATEGORY, UNCATEGORISED
from app.services.document_extraction import DocumentNotFound
from app.services.document_intelligence import CLASSIFICATION_FIELD, SUBTYPE_FIELD, VERSION_FIELD, PARENT_FIELD, REVIEW_RECEIPT_FIELD
from app.services.profile_reconciliation import DOCUMENT_ACTION_FIELDS, PROFILE_FIELDS

EXCLUDED_RECEIPT_TYPES = frozenset({
    "receipt",
    "payment_receipt",
    "sales_receipt",
    "fee_receipt",
    "rent_receipt",
})

EXCLUDED_METADATA_FIELDS = frozenset({
    VERSION_FIELD,
    REVIEW_RECEIPT_FIELD,
    PARENT_FIELD,
    "page_count",
    "ocr_engine",
    "confidence_score",
    "page_number",
    "processing_status",
    "extraction_method",
})

USEFUL_FIELDS = PROFILE_FIELDS | DOCUMENT_ACTION_FIELDS
MAX_SEARCH_RESULTS = 200
MAX_QUERY_LEN = 200
QUERY_CHUNK = 50


def normalize_text(value: str) -> str:
    text = unicodedata.normalize("NFKC", value).casefold()
    text = text.replace("_", " ").replace(":", " ")
    return " ".join(text.split())


def compact_text(value: str) -> str:
    return re.sub(r"[\s\-/.,()]+", "", normalize_text(value))


def field_display_name(field_name: str) -> str:
    if field_name in {CLASSIFICATION_FIELD, SUBTYPE_FIELD}:
        return "document type"
    return normalize_text(field_name)


def is_useful_field(field_name: str) -> bool:
    base = field_name.split(":", 1)[0].strip().casefold()
    if field_name in EXCLUDED_METADATA_FIELDS or base in EXCLUDED_METADATA_FIELDS:
        return False
    if field_name in {CLASSIFICATION_FIELD, SUBTYPE_FIELD}:
        return True
    return base in USEFUL_FIELDS or base.startswith("lab_result")


def date_variants(value: str) -> list[str]:
    """Allow DD-MM-YYYY queries to match ISO YYYY-MM-DD stored values."""
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value.strip()):
        try:
            parsed = date.fromisoformat(value.strip())
            return [parsed.isoformat(), parsed.strftime("%d-%m-%Y"), parsed.strftime("%d/%m/%Y")]
        except ValueError:
            pass
    return []


def category_display(document_type: str | None) -> str:
    trimmed = (document_type or "").strip()
    if not trimmed or trimmed == PENDING_CATEGORY:
        return UNCATEGORISED
    return trimmed


def _fetch_all(query, limit: int = 10_000) -> list[dict]:
    results = []
    query = query.order("id")
    for start in range(0, limit, 500):
        batch = query.range(start, start + 499).execute().data or []
        results.extend(batch)
        if len(batch) < 500:
            return results
    return results


def search_documents(
    client,
    owner_user_id: str,
    raw_query: str,
    family_profile_id: str | None = None,
    category: str | None = None,
) -> dict:
    cleaned = raw_query.strip()[:MAX_QUERY_LEN]
    norm_query = normalize_text(cleaned)
    if not norm_query:
        return {"query": "", "matches": []}

    tokens = norm_query.split()
    compact_tokens = [compact_text(token) for token in tokens if compact_text(token)]

    # Verify family profile ownership when explicitly scoping to a family member.
    if family_profile_id:
        owned_family = (
            client.table("family_profiles")
            .select("id")
            .eq("id", family_profile_id)
            .eq("owner_user_id", owner_user_id)
            .limit(1)
            .execute()
            .data
            or []
        )
        if not owned_family:
            raise DocumentNotFound()

    doc_query = (
        client.table("documents")
        .select("id,owner_user_id,family_profile_id,title,document_type")
        .eq("owner_user_id", owner_user_id)
    )
    if family_profile_id:
        doc_query = doc_query.eq("family_profile_id", family_profile_id)

    documents = _fetch_all(doc_query)
    if category and category.lower() != "all":
        target = category.strip().lower()
        documents = [
            doc for doc in documents
            if category_display(doc.get("document_type")).lower() == target
        ]

    if not documents:
        return {"query": cleaned, "matches": []}

    fields_by_doc: dict[str, list[dict]] = {str(doc["id"]): [] for doc in documents}
    doc_ids = list(fields_by_doc.keys())
    for offset in range(0, len(doc_ids), QUERY_CHUNK):
        chunk = doc_ids[offset:offset + QUERY_CHUNK]
        rows = _fetch_all(
            client.table("document_fields")
            .select("id,document_id,field_name,field_value,normalized_value,review_status")
            .eq("owner_user_id", owner_user_id)
            .in_("document_id", chunk)
        )
        for row in rows:
            doc_id = str(row["document_id"])
            if doc_id in fields_by_doc:
                fields_by_doc[doc_id].append(row)

    matches = []
    for doc in documents:
        doc_id = str(doc["id"])
        doc_fields = fields_by_doc.get(doc_id, [])

        # Exclude transaction receipts from intelligent search.
        doc_types = {
            (row.get("normalized_value") or row.get("field_value") or "").strip().casefold()
            for row in doc_fields
            if row.get("field_name") in {CLASSIFICATION_FIELD, SUBTYPE_FIELD, PARENT_FIELD}
        }
        if doc_types & EXCLUDED_RECEIPT_TYPES:
            continue

        segments: list[tuple[str, str]] = []
        title = str(doc.get("title") or "")
        if title:
            segments.append(("title", title))
        cat_label = category_display(doc.get("document_type"))
        segments.append(("category", cat_label))

        for row in doc_fields:
            if row.get("review_status") == "dismissed":
                continue
            name = str(row.get("field_name") or "")
            if not is_useful_field(name):
                continue
            raw_val = str(row.get("field_value") or "")
            norm_val = str(row.get("normalized_value") or "")
            label = field_display_name(name)
            combined_parts = [label, name, raw_val]
            if norm_val and norm_val != raw_val:
                combined_parts.append(norm_val)
            combined_parts.extend(date_variants(norm_val or raw_val))
            combined = " ".join(part for part in combined_parts if part)
            if combined:
                segments.append((label, combined))

        full_norm = normalize_text(" ".join(text for _, text in segments))
        full_compact = compact_text(full_norm)

        all_match = True
        for token, c_token in zip(tokens, compact_tokens or [""] * len(tokens)):
            if token in full_norm:
                continue
            if len(c_token) >= 3 and c_token in full_compact:
                continue
            all_match = False
            break

        if not all_match:
            continue

        matched_labels: list[str] = []
        for label, text in segments:
            t_norm = normalize_text(text)
            t_compact = compact_text(t_norm)
            if any(
                (tok in t_norm) or (len(ct) >= 3 and ct in t_compact)
                for tok, ct in zip(tokens, compact_tokens or [""] * len(tokens))
            ):
                if label not in matched_labels:
                    matched_labels.append(label)

        matches.append({"document_id": doc_id, "matched_fields": matched_labels[:5]})
        if len(matches) >= MAX_SEARCH_RESULTS:
            break

    return {"query": cleaned, "matches": matches}


def has_pending_review_fields(client, owner_user_id: str, document_id: str) -> bool:
    """Return True if a completed document has useful fields still awaiting review."""
    rows = (
        client.table("document_fields")
        .select("field_name,review_status")
        .eq("owner_user_id", owner_user_id)
        .eq("document_id", document_id)
        .eq("review_status", "pending")
        .limit(100)
        .execute()
        .data
        or []
    )
    return any(
        row.get("field_name") not in {CLASSIFICATION_FIELD, SUBTYPE_FIELD, PARENT_FIELD, VERSION_FIELD}
        and is_useful_field(str(row.get("field_name") or ""))
        for row in rows
    )
