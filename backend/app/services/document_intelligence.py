"""Local rule analysis and owner-scoped, review-preserving field reconciliation."""
from uuid import UUID, uuid5
import json
import re

from app.services.rule_intelligence import Analysis, analyze_pages
from app.services.rule_intelligence.engine import MAX_TEXT_CHARS, alias_key
from app.services.rule_intelligence.catalog import FIELD_RULES
from app.services.rule_intelligence.models import ENGINE_VERSION, Field, Source
from app.services.rule_intelligence.normalization import (
    ADDRESS_FIELDS,
    LOCATION_FIELDS,
    clean,
    normalize,
    strip_location_punctuation,
)
from app.services.text_extraction import ExtractedPage
from app.core.config import get_settings

CLASSIFICATION_FIELD = "document_classification"
SUBTYPE_FIELD = "document_subtype"
PARENT_FIELD = "document_parent_classification"
VERSION_FIELD = "document_analysis_version"
REVIEW_RECEIPT_FIELD = "document_review_receipt"
INTERNAL_FIELDS = frozenset({VERSION_FIELD, REVIEW_RECEIPT_FIELD})
MAX_SAVED_FIELDS = 10_000

FILENAME_TYPE_STEMS = {
    "aadhaar": "aadhaar", "pan_card": "pan-card", "driving_licence": "driving-licence",
    "voter_id": "voter-id", "passport": "passport",
    "vehicle_registration_certificate": "vehicle-registration",
}


def suggested_document_filename(fields: list[dict]) -> str | None:
    """Return a useful, identifier-free local filename suggestion."""
    classification = next((row.get("field_value") for row in fields
                           if row.get("field_name") == CLASSIFICATION_FIELD), None)
    stem = FILENAME_TYPE_STEMS.get(classification)
    if not stem:
        return None
    year = next((str(row.get("normalized_value"))[:4] for preferred in ("registration_date", "issue_date")
                 for row in fields if row.get("field_name") == preferred
                 and re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(row.get("normalized_value") or ""))), None)
    return f"{stem}-{year}.pdf" if year else f"{stem}.pdf"


def analyze_pages_with_fallback(pages: list[ExtractedPage], *, filename: str | None = None) -> Analysis:
    """Use local rules for recognized types and privacy-filtered Groq for unknown types."""
    local = analyze_pages(pages, filename=filename)
    if local.classification.document_type != "other":
        return local
    if not get_settings().groq_extraction_enabled:
        return local

    from app.services.groq_extraction import extract_document_fields_with_groq, redact_sensitive_text

    safe_pages = [ExtractedPage(page.page_number, redact_sensitive_text(page.text), page.method) for page in pages]
    extracted = extract_document_fields_with_groq("\n\n".join(page.text for page in safe_pages))
    safe_by_page = {page.page_number: page.text for page in safe_pages}
    original_by_page = {page.page_number: page.text for page in pages}
    kind_by_name: dict[str, set[str]] = {}
    for rule in FIELD_RULES:
        kind_by_name.setdefault(rule.name, set()).add(rule.kind)
    aliases_by_name: dict[str, set[str]] = {}
    for rule in FIELD_RULES:
        aliases_by_name.setdefault(rule.name, set()).update(alias_key(alias) for alias in rule.aliases)
    fields = list(local.fields)
    existing_names = {field.field_name for field in fields} | {conflict.field_name for conflict in local.conflicts}
    for item in extracted.fields:
        if item.field_name not in aliases_by_name or item.field_name in existing_names:
            continue
        citation = None
        for page in pages:
            if item.field_value in safe_by_page[page.page_number] and item.field_value in original_by_page[page.page_number]:
                evidence = next((line for line in page.text.splitlines() if item.field_value in line), None)
                prefix = evidence[:evidence.find(item.field_value)].strip(" :：=#-–—\t") if evidence else ""
                if evidence and alias_key(prefix) in aliases_by_name[item.field_name]:
                    citation = Source(page.page_number, evidence, page.method)
                    break
        if citation is None:
            continue
        field_value = (strip_location_punctuation(item.field_value)
                       if item.field_name in LOCATION_FIELDS or item.field_name in ADDRESS_FIELDS
                       else item.field_value)
        if not field_value:
            continue
        kinds = kind_by_name.get(item.field_name, {"text"})
        normalized = next((result.value for kind in sorted(kinds)
                           if (result := normalize(kind, field_value)) is not None and result.value is not None), None)
        if normalized is None:
            continue
        fields.append(Field(item.field_name, field_value, normalized, item.confidence_score, (citation,)))
        existing_names.add(item.field_name)

    # Groq's type label is untrusted. Unknown stays deterministic "other" so
    # it cannot activate travel, category, or profile-specific behavior.
    return Analysis(local.classification, tuple(fields), local.conflicts)


def analysis_input_fits(pages: list[ExtractedPage]) -> bool:
    return bool(pages) and sum(len(page.text) for page in pages) <= MAX_TEXT_CHARS


def field_rows(document: dict, pages: list[ExtractedPage], analysis: Analysis) -> list[dict]:
    """Project grounded results onto the existing document_fields schema.

    Qualified observations keep distinct names, and conflicting candidates are
    excluded until a reviewer can establish the correct value from the source.
    """
    def row(name: str, value: str, normalized: str | None, confidence: float, page_number: int) -> dict:
        return {
            "id": str(uuid5(UUID(str(document["id"])), name.casefold())),
            "document_id": document["id"], "owner_user_id": document["owner_user_id"],
            "field_name": name, "field_value": value, "normalized_value": normalized,
            "confidence_score": confidence, "page_number": page_number,
            "review_status": "pending",
        }

    classification = analysis.classification
    classification_page = (classification.sources[0].page_number if classification.sources
                           else next(page.page_number for page in pages if page.text.strip()))
    subtype = classification.subtype
    if subtype and classification.subtype_confidence is not None and classification.subtype_sources:
        subtype_page = classification.subtype_sources[0].page_number
        rows = [row(CLASSIFICATION_FIELD, subtype, subtype, classification.subtype_confidence, subtype_page),
                row(PARENT_FIELD, classification.document_type, classification.document_type,
                    classification.confidence, classification_page),
                # Retain the historical subtype key for existing consumers and
                # as specific evidence if the main classification was reviewed.
                row(SUBTYPE_FIELD, subtype, subtype, classification.subtype_confidence, subtype_page)]
    else:
        rows = [row(CLASSIFICATION_FIELD, classification.document_type, classification.document_type,
                    classification.confidence, classification_page)]
    names = {CLASSIFICATION_FIELD, SUBTYPE_FIELD, PARENT_FIELD, VERSION_FIELD, REVIEW_RECEIPT_FIELD}
    page_text = {page.page_number: " ".join(page.text.split()) for page in pages}
    for field in analysis.fields:
        name = field.field_name
        if field.qualifier:
            name += ":" + field.qualifier.casefold().strip()
        citation = next((citation for citation in field.sources
                         if field.field_value in citation.evidence
                         and " ".join(citation.evidence.split()) in page_text.get(citation.page_number, "")), None)
        if citation is None or name.casefold() in names:
            continue
        names.add(name.casefold())
        rows.append(row(name, field.field_value, field.normalized_value, field.confidence, citation.page_number))
    return rows


def list_fields(client, document: dict) -> list[dict]:
    results = []
    for offset in range(0, MAX_SAVED_FIELDS, 500):
        batch = (client.table("document_fields").select("*")
                 .eq("owner_user_id", document["owner_user_id"]).eq("document_id", document["id"])
                 .neq("field_name", REVIEW_RECEIPT_FIELD).order("id").range(offset, offset + 499).execute().data or [])
        results.extend(batch)
        if len(batch) < 500:
            return results
    raise ValueError("Too many existing document fields.")


# Older rule versions used generic identifiers even when a document was specific.
# Derive compatible replacements from shared aliases, plus the names retired in
# previous releases. Only uniquely matching source values may be migrated.
GENERIC_FIELDS = {
    "document_number", "certificate_number", "invoice_number", "receipt_number", "report_number",
    "statement_number", "utility_bill_number", "tax_certificate_number", "tax_id", "reference_number",
    "registration_number", "assessment_year", "invoice_date", "billing_date", "marksheet_number",
}
ALIASES_BY_NAME: dict[str, set[str]] = {}
KINDS_BY_NAME: dict[str, set[str]] = {}
for _rule in FIELD_RULES:
    ALIASES_BY_NAME.setdefault(_rule.name, set()).update(alias_key(alias) for alias in _rule.aliases)
    KINDS_BY_NAME.setdefault(_rule.name, set()).add(_rule.kind)
LEGACY_TARGETS = {
    name: {target for target, aliases in ALIASES_BY_NAME.items() if target != name and aliases & ALIASES_BY_NAME.get(name, set())}
    for name in GENERIC_FIELDS
}
LEGACY_TARGETS["tax_id"].update({"gstin", "pan_number", "vat_number", "tin", "tan_number"})
LEGACY_TARGETS["reference_number"].add("transaction_id")
LEGACY_TARGETS["assessment_year"].add("financial_year")


def analysis_current(fields: list[dict]) -> bool:
    return (any(row.get("field_name") == CLASSIFICATION_FIELD for row in fields)
            and any(row.get("field_name") == VERSION_FIELD and row.get("field_value") == ENGINE_VERSION for row in fields))


def extraction_ambiguities(fields: list[dict]) -> list[str]:
    marker = next((row.get("normalized_value") for row in fields if row.get("field_name") == VERSION_FIELD), None)
    if not marker or marker == ENGINE_VERSION:
        return []
    try:
        names = json.loads(marker)
        if isinstance(names, list) and all(isinstance(name, str) for name in names):
            return names
    except (ValueError, TypeError):
        pass
    return []


TRAVEL_TYPES = frozenset({"travel_ticket", "bus_ticket", "train_ticket", "flight_ticket"})


def is_travel_document(fields):
    return any(row.get("field_name") in {CLASSIFICATION_FIELD, PARENT_FIELD, SUBTYPE_FIELD}
               and row.get("field_value") in TRAVEL_TYPES for row in fields)


def public_fields(fields: list[dict]) -> list[dict]:
    return [row for row in fields if row.get("field_name") not in INTERNAL_FIELDS]


def field_key(row: dict) -> str:
    return row["field_name"].strip().casefold()


def machine_pending(row: dict) -> bool:
    if row.get("review_status") != "pending":
        return False
    value = row.get("normalized_value")
    raw = row.get("field_value", "")
    if value is None or clean(value).casefold() == clean(raw).casefold():
        return True
    kinds = KINDS_BY_NAME.get(field_key(row).split(":", 1)[0], set())
    return any(result is not None and result.value == value for result in (normalize(kind, raw) for kind in kinds))


def same_source_value(left: dict, right: dict) -> bool:
    def key(row: dict) -> str:
        # Identifier spacing and hyphen differences introduced by OCR are safe
        # to ignore, but never compare against a user-corrected normalized value.
        return re.sub(r"[\s-]+", "", clean(row.get("field_value", ""))).casefold()
    return bool(key(left)) and key(left) == key(right)


def guarded_change(client, document: dict, row: dict, changes: dict | None) -> None:
    """CAS any reviewable field so concurrent user edits are never lost."""
    table = client.table("document_fields")
    query = table.delete() if changes is None else table.update(changes)
    query = (query.eq("id", row["id"]).eq("document_id", document["id"])
             .eq("owner_user_id", document["owner_user_id"])
             .eq("field_name", row["field_name"]).eq("field_value", row["field_value"])
             .eq("review_status", row["review_status"]))
    value = row.get("normalized_value")
    query = query.is_("normalized_value", "null") if value is None else query.eq("normalized_value", value)
    if not query.execute().data:
        raise ValueError("A document review changed during analysis. Retry with the current saved values.")


def machine_changes(row: dict, fresh: dict) -> dict:
    return {key: fresh[key] for key in ("field_value", "normalized_value", "confidence_score", "page_number")
            if row.get(key) != fresh[key]}


def save_fields(client, document: dict, rows: list[dict], ambiguities: tuple[str, ...] = ()) -> list[dict]:
    """Refresh machine proposals, retain review decisions, and stamp completion.

    A verified generic row is renamed in place only when the new specific
    field cites the same original value. The review ID, user's correction, and
    status survive. An unmatched reviewed or edited field remains available.
    """
    existing = [row for row in list_fields(client, document) if row["field_name"] != REVIEW_RECEIPT_FIELD]
    fresh = {field_key(row): row for row in rows}
    # Prefer a protected row if older data happens to contain duplicate names.
    by_name = {}
    for row in sorted(existing, key=lambda item: not machine_pending(item)):
        by_name[field_key(row)] = row
    marker = by_name.pop(VERSION_FIELD, None)
    if marker and marker["field_value"] != "pending":
        guarded_change(client, document, marker, {"field_value": "pending", "normalized_value": "pending"})

    if is_travel_document(rows):
        for name, old in list(by_name.items()):
            if name not in fresh and machine_pending(old):
                guarded_change(client, document, old, None)
                del by_name[name]

    # A verified old broad classification is still correct as the parent of a
    # newly identified subtype. Move that reviewed row intact instead of
    # replacing its verified value with the more specific proposal.
    primary = by_name.get(CLASSIFICATION_FIELD)
    parent = fresh.get(PARENT_FIELD)
    if (primary and parent and primary.get("review_status") == "verified"
            and primary.get("normalized_value") == parent["field_value"]
            and primary["field_value"] == parent["field_value"]):
        previous_parent = by_name.get(PARENT_FIELD)
        if previous_parent is None or (machine_pending(previous_parent) and same_source_value(previous_parent, parent)):
            if previous_parent:
                guarded_change(client, document, previous_parent, None)
            guarded_change(client, document, primary, {"field_name": PARENT_FIELD})
            by_name[PARENT_FIELD] = {**primary, "field_name": PARENT_FIELD}
            del by_name[CLASSIFICATION_FIELD]

    for name, old in list(by_name.items()):
        if name in fresh or name not in LEGACY_TARGETS:
            continue
        matches = [key for key in LEGACY_TARGETS[name] & fresh.keys() if same_source_value(old, fresh[key])]
        if len(matches) != 1:
            continue
        target_name = matches[0]
        target = fresh[target_name]
        duplicate = by_name.get(target_name)
        if duplicate:
            if machine_pending(old) and (machine_pending(duplicate) or same_source_value(old, duplicate)):
                guarded_change(client, document, old, None)
                del by_name[name]
                continue
            if not machine_pending(duplicate) or not same_source_value(old, duplicate):
                continue
            # Keep the reviewed legacy record and remove only the equivalent
            # generated duplicate, then give the reviewed record its precise name.
            guarded_change(client, document, duplicate, None)
            del by_name[target_name]
        changes = {"field_name": target["field_name"]}
        if machine_pending(old):
            changes.update(machine_changes(old, target))
        guarded_change(client, document, old, changes)
        by_name[target_name] = {**old, **changes}
        del by_name[name]

    # An obsolete machine-only subtype is misleading after an ambiguous or
    # different classification. Preserve reviewed historical data.
    for name in (SUBTYPE_FIELD, PARENT_FIELD):
        old = by_name.get(name)
        if old and name not in fresh and machine_pending(old):
            guarded_change(client, document, old, None)
            del by_name[name]

    missing = []
    used_ids = {str(row["id"]) for row in existing if row.get("id")}
    for name, target in fresh.items():
        old = by_name.get(name)
        if old is not None:
            if machine_pending(old):
                changes = machine_changes(old, target)
                if changes:
                    guarded_change(client, document, old, changes)
            continue
        target = dict(target)
        # A renamed historical row retains its ID. If later rules emit the old
        # key again, allocate a stable alternative rather than overwriting it.
        suffix = 0
        while target["id"] in used_ids:
            target["id"] = str(uuid5(UUID(str(document["id"])), f"field:{name}:{suffix}"))
            suffix += 1
        used_ids.add(target["id"])
        missing.append(target)
    if len(existing) + len(missing) + 1 >= MAX_SAVED_FIELDS:
        raise ValueError("Too many document fields.")
    if missing:
        client.table("document_fields").upsert(missing, on_conflict="id", ignore_duplicates=True).execute()

    # Write the version only after every field mutation has succeeded. A partial
    # network/database failure remains eligible for retry and never marks stale
    # generic rows as current. The existing schema also cascades this marker.
    version = {"id": str(uuid5(UUID(str(document["id"])), VERSION_FIELD)),
               "document_id": document["id"], "owner_user_id": document["owner_user_id"],
               "field_name": VERSION_FIELD, "field_value": ENGINE_VERSION,
               "normalized_value": json.dumps(sorted(set(ambiguities))) if ambiguities else ENGINE_VERSION, "review_status": "pending",
               "confidence_score": None, "page_number": None}
    client.table("document_fields").upsert(version, on_conflict="id").execute()
    return list_fields(client, document)
