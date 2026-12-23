"""Compare document proposals against independently stored, owner-scoped facts."""
from dataclasses import dataclass
from datetime import date
import hashlib
import json
import re
from uuid import UUID, uuid5

from app.services.document_extraction import DocumentNotFound, owned_document
from app.services.document_intelligence import list_fields, guarded_change, public_fields, INTERNAL_FIELDS
from app.services.rule_intelligence.normalization import clean, normalize

PERSON_COLUMNS = {
    "full_name": "name", "date_of_birth": "date", "phone": "phone", "address_line": "address",
    "city": "text", "state": "text", "postal_code": "postal", "country": "text",
}
FAMILY_COLUMNS = {key: PERSON_COLUMNS[key] for key in ("full_name", "date_of_birth")}
SINGLETONS = {
    **PERSON_COLUMNS, "email": "email", "first_name": "name", "last_name": "name",
    "gender": "gender", "blood_group": "blood_group", "place_of_birth": "text",
    "permanent_address": "address", "current_address": "address", "mailing_address": "address",
    "district": "text", "nationality": "text",
    "aadhaar_number": "aadhaar", "pan_number": "pan", "driving_licence_number": "identifier",
    "passport_number": "identifier", "voter_id_number": "identifier", "residence_permit_number": "identifier",
}
# These may legitimately have several distinct values. Issuer context prevents
# an account number shared by two banks from being marked as the same record.
RECORDS = {
    "account_number": ("account", "bank_name"), "policy_number": ("identifier", "insurer"),
    "degree": ("text", "institution"), "institution": ("text", None),
    "graduation_date": ("date", "institution"), "certificate_number": ("identifier", "institution"),
    "degree_certificate_number": ("identifier", "institution"), "diploma_certificate_number": ("identifier", "institution"),
    "provisional_certificate_number": ("identifier", "institution"), "transfer_certificate_number": ("identifier", "institution"),
    "marksheet_number": ("identifier", "institution"), "transcript_number": ("identifier", "institution"),
    "grade_card_number": ("identifier", "institution"), "birth_certificate_number": ("identifier", None),
    "bank_certificate_number": ("identifier", "bank_name"), "customer_id": ("identifier", "bank_name"),
    "vehicle_registration_number": ("identifier", None),
}
DOCUMENT_ACTION_FIELDS = {
    "document_number", "issue_date", "expiry_date", "due_date", "non_transport_valid_until", "transport_valid_until",
    "invoice_number", "receipt_number", "fee_receipt_number", "rent_receipt_number", "report_number", "lab_report_number",
    "statement_number", "total_amount", "amount_paid", "closing_balance", "premium", "coverage_amount", "billing_date",
    "invoice_date", "receipt_date", "statement_date", "report_date", "admission_date", "discharge_date", "agreement_number",
    "appointment_date", "electricity_bill_number", "water_bill_number", "gas_bill_number", "telephone_bill_number",
    "utility_bill_number", "tax_certificate_number", "form_16_certificate_number", "acknowledgement_number",
}
PROFILE_FIELDS = set(SINGLETONS) | set(RECORDS)
CURRENT_CATEGORY = "document_information"
HISTORY_CATEGORY = "document_information_history"


class InvalidValue(ValueError):
    """A proposed correction cannot be safely normalized."""


class ReconciliationChanged(Exception):
    """A source field or trusted value changed after the user saw it."""


def category(base: str, family_id: str | None) -> str:
    # Existing profile_items has no family_profile_id column. Exact category
    # namespaces keep family items out of personal/education queries. The
    # referenced member must be resolved via owner-scoped family_profiles first.
    return f"{base}:{family_id}" if family_id else base


def canonical(field: str, value: str | None) -> str | None:
    if not value:
        return None
    kind = SINGLETONS.get(field) or RECORDS.get(field, ("text", None))[0]
    normalized = normalize(kind, value)
    if not normalized or normalized.value is None:
        return None
    result = normalized.value
    if field == "date_of_birth" and not "1900-01-01" <= result <= date.today().isoformat():
        return None
    if field == "account_number" and re.search(r"[X*•]", result, re.I):
        return None
    if kind == "phone":
        # Keep country-code digits; ignore the presentation plus sign.
        return result.lstrip("+")
    if kind in {"identifier", "aadhaar", "pan", "account", "postal"}:
        return re.sub(r"[\s-]+", "", result).casefold()
    # Unicode case/spacing and superficial punctuation in names/addresses.
    if kind == "address":
        return clean(re.sub(r"[,;.]", " ", result)).casefold()
    if kind in {"name", "text"}:
        return re.sub(r"\s*([,.;])\s*", r"\1", clean(result)).casefold().rstrip(".,;")
    return result.casefold() if kind != "email" else result


def accepted_value(field: str, value: str) -> str | None:
    if canonical(field, value) is None:
        return None
    kind = SINGLETONS.get(field) or RECORDS[field][0]
    return normalize(kind, value).value


def source_value(row: dict) -> str | None:
    # Local extraction deliberately leaves ambiguous normalized values null.
    if row.get("normalized_value") is None and row.get("confidence_score") is not None:
        return None
    return row.get("normalized_value") or row.get("field_value")


def rows(query) -> list[dict]:
    """Page PostgREST queries so an account with many documents is not truncated."""
    result = []
    query = query.order("id")
    for start in range(0, 100_000, 500):
        batch = query.range(start, start + 499).execute().data or []
        result.extend(batch)
        if len(batch) < 500:
            return result
    raise ValueError("Too many records to reconcile at once.")


@dataclass
class Trusted:
    owner: str
    family_id: str | None
    profile: dict | None
    items: list[dict]
    education: list[dict]
    account_email: str | None = None

    @property
    def columns(self):
        return FAMILY_COLUMNS if self.family_id else PERSON_COLUMNS

    def current(self, field: str) -> tuple[str | None, dict | None]:
        if field in self.columns:
            return (self.profile or {}).get(field), None
        current = next((item for item in self.items if item["category"] == category(CURRENT_CATEGORY, self.family_id)
                        and item["label"] == field and item["id"] == self.item_id(CURRENT_CATEGORY, field)), None)
        if current:
            return current["value"], current
        return (self.account_email if field == "email" and not self.family_id else None), None

    def item_id(self, base: str, field: str, value_key: str = "", context_key: str = "") -> str:
        return str(uuid5(UUID(self.owner), json.dumps(["elivo-reconciliation", self.family_id, base, field, value_key, context_key], ensure_ascii=False)))


def load_trusted(client, owner: str, family_id: str | None, account_email: str | None = None) -> Trusted:
    if family_id:
        profile = (client.table("family_profiles").select("id,owner_user_id,full_name,date_of_birth")
                   .eq("id", family_id).eq("owner_user_id", owner).limit(1).execute().data or [])
        if not profile:
            raise DocumentNotFound()
    else:
        profile = (client.table("profiles").select("user_id," + ",".join(PERSON_COLUMNS))
                   .eq("user_id", owner).limit(1).execute().data or [])
    items = rows(client.table("profile_items").select("id,category,label,value,organization,is_verified,source_document_id")
                 .eq("owner_user_id", owner).eq("is_verified", True)
                 .in_("category", [category(CURRENT_CATEGORY, family_id), category(HISTORY_CATEGORY, family_id)]))
    education = [] if family_id else rows(client.table("profile_items").select("id,value,organization,end_date")
                                        .eq("owner_user_id", owner).eq("category", "education"))
    return Trusted(owner, family_id, profile[0] if profile else None, items, education, account_email if not family_id else None)


def record_context(field: str, fields: list[dict]) -> str | None:
    key = RECORDS[field][1]
    if not key:
        return None
    values = {value for row in fields if row["field_name"] == key and row["review_status"] != "dismissed"
              and (value := source_value(row))}
    return next(iter(values)) if len(values) == 1 else None


def same_context(left: str | None, right: str | None) -> bool:
    return (canonical("context", left) or "") == (canonical("context", right) or "")


def evidence_token(row: dict, current: str | None, context: str | None, family_id: str | None) -> str:
    values = [row["id"], row["document_id"], row["field_name"], row["field_value"], row.get("normalized_value"),
              row["review_status"], current, context, family_id]
    return hashlib.sha256(json.dumps(values, ensure_ascii=False).encode()).hexdigest()


def profile_target(row: dict, fields: list[dict]) -> str:
    """Promote explicitly residential addresses when no generic address exists."""
    field = row["field_name"]
    if field in {"current_address", "permanent_address"}:
        candidates = {item["field_name"] for item in fields if item["review_status"] != "dismissed"}
        if "address_line" not in candidates and (field == "current_address" or "current_address" not in candidates):
            return "address_line"
    return field


def compare(trusted: Trusted, document: dict, row: dict, fields: list[dict]) -> dict | None:
    if row["field_name"] in INTERNAL_FIELDS:
        return None
    field = profile_target(row, fields)
    if field not in PROFILE_FIELDS:
        return None
    value = source_value(row)
    key = canonical(field, value)
    current, context = None, None
    if field in SINGLETONS:
        current, _ = trusted.current(field)
        prior = [item["value"] for item in trusted.items if item["label"] == field
                 and item["category"] == category(HISTORY_CATEGORY, trusted.family_id)]
        state = ("needs_review" if key is None else "matching" if key == canonical(field, current) else
                 "historical" if any(key == canonical(field, old) for old in prior) else
                 "conflict" if current and current.strip() else "new")
    else:
        context = record_context(field, fields)
        records = [(item["value"], item.get("organization")) for item in trusted.items
                   if item["label"] == field and item["category"] == category(CURRENT_CATEGORY, trusted.family_id)]
        if field in {"degree", "institution", "graduation_date"}:
            column = {"degree": "value", "institution": "organization", "graduation_date": "end_date"}[field]
            records.extend((item[column], item.get("organization") if RECORDS[field][1] else None)
                           for item in trusted.education if item.get(column))
        state = "needs_review" if key is None else "matching" if any(
            key == canonical(field, existing) and same_context(context, issuer) for existing, issuer in records) else "new"
    if row["review_status"] == "dismissed":
        state = "dismissed"
    return {"id": row["id"], "document_id": document["id"], "field_name": row["field_name"], "profile_field": field,
            "value": value or row["field_value"], "current_value": current, "context": context,
            "state": state, "mode": "single" if field in SINGLETONS else "record", "source": document["title"], "family_profile_id": trusted.family_id,
            "page": row.get("page_number"), "confidence": row.get("confidence_score"),
            "review_status": row["review_status"], "token": evidence_token(row, current, context, trusted.family_id)}


def document_review(client, owner: str, document_id: str, account_email: str | None = None) -> tuple[dict, Trusted, list[dict]]:
    document = owned_document(client, owner, document_id)
    trusted = load_trusted(client, owner, document.get("family_profile_id"), account_email)
    fields = list_fields(client, document)
    return document, trusted, fields


def review_document(client, owner: str, document_id: str, account_email: str | None = None) -> dict:
    document, trusted, fields = document_review(client, owner, document_id, account_email)
    from app.services.document_review_batch import review_token, routine_ids
    return {"snapshot": review_token(document, trusted, fields), "fields": public_fields(fields),
            "suggestions": [proposal for row in public_fields(fields) if (proposal := compare(trusted, document, row, fields))],
            "family_profile_id": trusted.family_id, "subject_name": (trusted.profile or {}).get("full_name"),
            "routine_fields": routine_ids(fields)}


def all_suggestions(client, owner: str, family_id: str | None = None, account_email: str | None = None) -> dict:
    trusted = load_trusted(client, owner, family_id, account_email)
    query = client.table("documents").select("id,title,family_profile_id,owner_user_id,storage_path").eq("owner_user_id", owner).eq("processing_status", "completed")
    query = query.eq("family_profile_id", family_id) if family_id else query.is_("family_profile_id", "null")
    documents = rows(query)
    suggestions = []
    # Chunk the IN filter to prevent URLs exceeding PostgREST limits.
    for offset in range(0, len(documents), 50):
        group = {doc["id"]: doc for doc in documents[offset:offset + 50]}
        fields = rows(client.table("document_fields").select("*").eq("owner_user_id", owner)
                      .in_("document_id", list(group)).in_("field_name", sorted(PROFILE_FIELDS | {context for _, context in RECORDS.values() if context})))
        by_doc = {doc_id: [] for doc_id in group}
        for field in fields:
            if field["document_id"] in by_doc:
                by_doc[field["document_id"]].append(field)
        for doc_id, doc_fields in by_doc.items():
            suggestions.extend(proposal for row in doc_fields if (proposal := compare(trusted, group[doc_id], row, doc_fields)))
    # Different documents can disagree before a trusted value exists. Preserve
    # this consistency-check signal while treating each as a new proposal.
    pending_values: dict[str, set[str]] = {}
    for proposal in suggestions:
        if proposal["mode"] == "single" and proposal["state"] == "new":
            key = canonical(proposal["profile_field"], proposal["value"])
            if key:
                pending_values.setdefault(proposal["profile_field"], set()).add(key)
    for proposal in suggestions:
        proposal["competing"] = proposal["state"] == "new" and len(pending_values.get(proposal["profile_field"], set())) > 1
    # Most actionable proposals first. Matching values need no repeated review.
    suggestions.sort(key=lambda item: ({"conflict": 0, "new": 1, "needs_review": 2}.get(item["state"], 3), item["field_name"], item["id"]))
    return {"suggestions": suggestions, "family_profile_id": family_id, "subject_name": (trusted.profile or {}).get("full_name")}


def trusted_items(client, owner: str, family_id: str | None, account_email: str | None = None) -> list[dict]:
    trusted = load_trusted(client, owner, family_id, account_email)
    result = []
    for item in trusted.items:
        field = item["label"]
        if field not in PROFILE_FIELDS:
            continue
        historical = item["category"] == category(HISTORY_CATEGORY, family_id)
        if historical and canonical(field, item["value"]) == canonical(field, trusted.current(field)[0]):
            continue
        result.append({"id": item["id"], "field_name": field, "value": item["value"],
                       "context": item.get("organization"), "historical": historical})
    return sorted(result, key=lambda item: (item["historical"], item["field_name"], item["value"]))


def insert_item(client, trusted: Trusted, base: str, field: str, value: str, source: str | None,
                context: str | None = None, singleton: bool = False) -> dict:
    key = "" if singleton else canonical(field, value) or clean(value).casefold()
    identifier = trusted.item_id(base, field, key, canonical("context", context) or "")
    cat = category(base, trusted.family_id)
    payload = {"id": identifier, "owner_user_id": trusted.owner, "category": cat, "label": field,
               "value": value, "is_verified": True, "source_document_id": source, "organization": context}
    client.table("profile_items").upsert(payload, on_conflict="id", ignore_duplicates=True).execute()
    saved = (client.table("profile_items").select("*").eq("owner_user_id", trusted.owner).eq("id", identifier)
             .eq("category", cat).eq("label", field).limit(1).execute().data or [])
    if not saved or not saved[0]["is_verified"] or canonical(field, saved[0]["value"]) != canonical(field, value):
        raise ReconciliationChanged()
    return saved[0]


def match_value(query, key: str, value):
    return query.is_(key, "null") if value is None else query.eq(key, value)


def save_singleton(client, trusted: Trusted, field: str, value: str, document_id: str) -> None:
    old, record = trusted.current(field)
    if canonical(field, old) == canonical(field, value):
        return
    if old and old.strip():
        insert_item(client, trusted, HISTORY_CATEGORY, field, old, record.get("source_document_id") if record else None)
    if field in trusted.columns:
        if trusted.family_id:
            query = client.table("family_profiles").update({field: value}).eq("owner_user_id", trusted.owner).eq("id", trusted.family_id)
        elif trusted.profile is None:
            client.table("profiles").upsert({"user_id": trusted.owner}, on_conflict="user_id", ignore_duplicates=True).execute()
            query = client.table("profiles").update({field: value}).eq("user_id", trusted.owner)
        else:
            query = client.table("profiles").update({field: value}).eq("user_id", trusted.owner)
        if not match_value(query, field, old).execute().data:
            raise ReconciliationChanged()
    elif record:
        update = (client.table("profile_items").update({"value": value, "source_document_id": document_id})
                  .eq("owner_user_id", trusted.owner).eq("id", record["id"]).eq("category", record["category"])
                  .eq("label", field).eq("is_verified", True).eq("value", old))
        if not update.execute().data:
            raise ReconciliationChanged()
    else:
        insert_item(client, trusted, CURRENT_CATEGORY, field, value, document_id, singleton=True)
    # Snapshot an explicitly accepted column value so it can still be identified
    # as historical if a later manual profile edit replaces it.
    if field in trusted.columns:
        insert_item(client, trusted, HISTORY_CATEGORY, field, value, document_id)


def resolve(client, owner: str, document_id: str, field_id: str, token: str, decision: str, value: str | None,
            account_email: str | None = None) -> dict:
    document, trusted, fields = document_review(client, owner, document_id, account_email)
    if document["processing_status"] != "completed":
        raise ReconciliationChanged()
    row = next((row for row in fields if row["id"] == field_id), None)
    proposal = compare(trusted, document, row, fields) if row else None
    if not proposal:
        raise DocumentNotFound()
    if proposal["token"] != token:
        raise ReconciliationChanged()
    if decision == "retain":
        guarded_change(client, document, row, {"review_status": "dismissed"})
        return {"state": "dismissed"}
    field = proposal["profile_field"]
    normalized = accepted_value(field, value if value is not None else proposal["value"])
    if normalized is None:
        raise InvalidValue("Enter a valid, unambiguous value before accepting.")
    if field in SINGLETONS:
        save_singleton(client, trusted, field, normalized, document_id)
    else:
        revised = {**row, "normalized_value": normalized, "review_status": "verified"}
        if compare(trusted, document, revised, fields)["state"] != "matching":
            insert_item(client, trusted, CURRENT_CATEGORY, field, normalized, document_id, proposal["context"])
    # Save trusted information first. If the source disappears or a concurrent
    # review wins afterward, the accepted value remains independent and durable.
    guarded_change(client, document, row, {"normalized_value": normalized, "review_status": "verified"})
    return {"state": "matching"}
