"""Build a complete, validated document review transaction before any write."""
import hashlib
import json
import re
from uuid import UUID

from app.services import profile_reconciliation as reconciliation
from app.services import document_deadlines as deadlines
from app.services.document_categories import VAULT_CATEGORIES
from app.services.document_intelligence import REVIEW_RECEIPT_FIELD, public_fields, KINDS_BY_NAME, is_travel_document
from app.services.rule_intelligence.normalization import normalize, normalize_date, location_key

CATEGORIES = VAULT_CATEGORIES
CLASSIFICATION = {"document_classification", "document_parent_classification", "document_subtype"}
FIELD_KEYS = ("id", "field_name", "field_value", "normalized_value", "review_status", "confidence_score", "page_number")
DOCUMENT_KEYS = ("title", "document_type", "processing_status", "family_profile_id", "storage_path", "reviewed_deadlines")


class BatchValidationError(ValueError):
    def __init__(self, errors: dict[str, str]):
        self.errors = errors
        super().__init__("Review the highlighted fields before saving.")


def digest(value) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def field_snapshot(fields):
    return sorted(({key: row.get(key) for key in FIELD_KEYS} for row in fields
                   if row["field_name"] != REVIEW_RECEIPT_FIELD), key=lambda row: row["id"])


def snapshot(document, trusted, fields):
    profile_keys = ("id", "owner_user_id", *trusted.columns) if trusted.family_id else ("user_id", *trusted.columns)
    return {"document": {key: (document.get(key) or {} if key == "reviewed_deadlines" else document.get(key)) for key in DOCUMENT_KEYS},
            "fields": field_snapshot(fields),
            "profile": {key: trusted.profile.get(key) for key in profile_keys} if trusted.profile is not None else None,
            "items": sorted(trusted.items, key=lambda item: item["id"]),
            "education": sorted(trusted.education, key=lambda item: item["id"])}


def receipt_id_for(document_id: str) -> str:
    # PostgreSQL can reproduce this deterministic ID with its built-in SHA-256,
    # without installing a UUID or cryptography extension.
    return str(UUID(hashlib.sha256(f"elivo:document_review_receipt:{document_id}".encode()).hexdigest()[:32]))


def read_receipt(client, document):
    rows = (client.table("document_fields").select("id,field_value")
            .eq("document_id", document["id"]).eq("owner_user_id", document["owner_user_id"])
            .eq("field_name", REVIEW_RECEIPT_FIELD).limit(2).execute().data or [])
    if len(rows) > 1 or (rows and (rows[0]["id"] != receipt_id_for(document["id"]) or not rows[0].get("field_value"))):
        raise reconciliation.ReconciliationChanged()
    return rows[0]["field_value"] if rows else None


def review_token(document, trusted, fields):
    return digest([snapshot(document, trusted, fields), trusted.account_email])


def routine_ids(fields):
    travel = is_travel_document(fields)
    eligible = reconciliation.DOCUMENT_ACTION_FIELDS if travel else reconciliation.PROFILE_FIELDS | reconciliation.DOCUMENT_ACTION_FIELDS
    public = public_fields(fields)
    has_boarding = travel and any(row["field_name"] == "boarding_point" and row["review_status"] != "dismissed"
                                  and location_key(row.get("normalized_value") or row["field_value"]) for row in public)
    travel_locations = {"boarding_point", "journey_origin", "destination", "dropping_point"}
    return [row["id"] for row in public if (row["field_name"] in eligible or row["field_name"].startswith("lab_result:"))
            and not (travel and row["field_name"] in travel_locations and
                     (not location_key(row.get("normalized_value") or row["field_value"])
                      or (has_boarding and row["field_name"] == "journey_origin")))]


def item_payload(trusted, base, field, value, source, context=None, singleton=False):
    key = "" if singleton else reconciliation.canonical(field, value) or reconciliation.clean(value).casefold()
    return {"id": trusted.item_id(base, field, key, reconciliation.canonical("context", context) or ""),
            "owner_user_id": trusted.owner, "category": reconciliation.category(base, trusted.family_id),
            "label": field, "value": value, "is_verified": True,
            "source_document_id": source, "organization": context}


def document_only_value(field, value):
    if not value.strip():
        return None
    if field.endswith("_date") or field.endswith("_until") or field == "date_of_birth":
        normalized = normalize_date(value)
        return normalized.value if normalized else None
    kinds = KINDS_BY_NAME.get(field.split(":", 1)[0], set())
    if field.startswith("lab_result:"):
        kinds = {"lab_result"}
    if kinds:
        # The same field may have several scoped aliases with distinct validators.
        # Accept only a concrete result from an applicable existing validator.
        for kind in sorted(kinds):
            normalized = normalize(kind, value)
            if normalized and normalized.value is not None:
                return normalized.value
        return None
    return value.strip()


def prepare(document, trusted, fields, body, now=None):
    """Return a write plan; validation and conflict checks precede the transaction."""
    if document["processing_status"] != "completed" or body["snapshot"] != review_token(document, trusted, fields):
        raise reconciliation.ReconciliationChanged()
    by_id = {row["id"]: row for row in public_fields(fields) if row["field_name"] not in CLASSIFICATION}
    routine = set(routine_ids(fields))
    decisions = body["changes"]
    ids = [str(change["field_id"]) for change in decisions]
    if len(ids) != len(set(ids)) or any(identifier not in by_id for identifier in ids):
        raise BatchValidationError({"review": "Review contains duplicate or unavailable fields."})
    # The routine review is a single explicit decision; no eligible field can be
    # accidentally omitted by a tab switch. Previously removed rows remain hidden.
    required = {identifier for identifier in routine if by_id[identifier]["review_status"] != "dismissed"}
    if not required.issubset(ids):
        raise BatchValidationError({"review": "Some routine fields are missing. Reload review before saving."})
    title = body.get("title")
    category = body.get("category")
    if title is not None and (not title.strip() or len(title.strip()) > 200):
        raise BatchValidationError({"title": "Enter a document title."})
    if category is not None and category not in CATEGORIES:
        raise BatchValidationError({"category": "Choose a valid category."})

    expected = snapshot(document, trusted, fields)
    profile_patch, item_changes, field_changes, errors = {}, {}, [], {}
    # All comparisons use the original trusted snapshot, so two fields cannot
    # silently replace one another within a single save.
    targets = {}
    choices = {str(change["field_id"]): change for change in decisions}
    effective_fields = []
    for row in fields:
        choice = choices.get(row["id"])
        if choice and choice["action"] == "remove":
            effective_fields.append({**row, "review_status": "dismissed"})
        elif choice and choice.get("value") is not None:
            effective_fields.append({**row, "normalized_value": choice["value"], "review_status": "verified"})
        else:
            effective_fields.append(row)
    existing_items = {item["id"]: item for item in trusted.items}

    def add_item(base, field, value, source, context=None, singleton=False):
        payload = item_payload(trusted, base, field, value, source, context, singleton)
        existing = existing_items.get(payload["id"])
        if existing:
            if reconciliation.canonical(field, existing["value"]) != reconciliation.canonical(field, value):
                raise reconciliation.ReconciliationChanged()
            return
        item_changes[payload["id"]] = {"op": "insert", "row": payload}

    for change in decisions:
        field_id = str(change["field_id"])
        row = by_id[field_id]
        if change["action"] == "remove":
            if row["review_status"] != "dismissed":
                field_changes.append({"id": field_id, "normalized_value": row.get("normalized_value"), "review_status": "dismissed"})
            continue
        proposal = reconciliation.compare(trusted, document, row, fields)
        name = proposal["profile_field"] if proposal else row["field_name"]
        value = change.get("value")
        if value is None:
            errors[field_id] = "Enter a value or remove this field."
            continue
        normalized = reconciliation.accepted_value(name, value) if proposal else document_only_value(name, value)
        if normalized is None:
            errors[field_id] = "Enter a valid, unambiguous value or remove this field."
            continue
        key = reconciliation.canonical(name, normalized) if proposal else normalized
        if proposal and name in reconciliation.SINGLETONS:
            current, record = trusted.current(name)
            current_key = reconciliation.canonical(name, current)
            if name in targets and targets[name] != key:
                errors[field_id] = "Two fields propose different values for the same profile detail. Remove or correct one."
                continue
            targets[name] = key
            if current and current.strip() and key != current_key and not change.get("replace"):
                errors[field_id] = "Choose Keep existing or Use edited value to resolve this conflict."
                continue
            if key != current_key:
                if current and current.strip():
                    add_item(reconciliation.HISTORY_CATEGORY, name, current, record.get("source_document_id") if record else None)
                if name in trusted.columns:
                    profile_patch[name] = normalized
                    add_item(reconciliation.HISTORY_CATEGORY, name, normalized, document["id"])
                elif record:
                    item_changes[record["id"]] = {"op": "update", "row": {**record, "owner_user_id": trusted.owner, "value": normalized, "source_document_id": document["id"]}}
                else:
                    add_item(reconciliation.CURRENT_CATEGORY, name, normalized, document["id"], singleton=True)
            elif proposal["state"] == "matching" and row["review_status"] != "dismissed" and value == proposal["value"]:
                # A genuine existing match does not require changing its review status.
                continue
        elif proposal:
            revised = {**row, "normalized_value": normalized, "review_status": "verified"}
            if reconciliation.compare(trusted, document, revised, effective_fields)["state"] != "matching":
                add_item(reconciliation.CURRENT_CATEGORY, name, normalized, document["id"], reconciliation.record_context(name, effective_fields))
            elif proposal["state"] == "matching" and value == proposal["value"]:
                continue
        if row.get("normalized_value") != normalized or row["review_status"] != "verified":
            field_changes.append({"id": field_id, "normalized_value": normalized, "review_status": "verified"})
    now = now or deadlines.current_time()
    offered = {proposal["id"]: proposal for proposal in deadlines.proposals(document, fields, now)}
    reminder_changes = []
    reminder_ids = set()
    accepted_reminder_keys = set()
    for decision in body.get("reminders", []):
        identifier = str(decision["id"])
        if identifier in reminder_ids or identifier not in offered:
            raise BatchValidationError({"review": "Reminder proposal changed. Reload review."})
        reminder_ids.add(identifier)
        proposal = offered[identifier]
        value = decision.get("date")
        scheduled_at = decision.get("scheduled_at")
        reminder_title = decision.get("title")
        if decision["action"] == "accept":
            if ("raw_time" in proposal and scheduled_at is None) or not deadlines.future_schedule(value, scheduled_at, now):
                errors[identifier] = "Enter a valid future reminder date and time, or remove it."
            if reminder_title is not None and (not isinstance(reminder_title, str) or not reminder_title.strip() or len(reminder_title.strip()) > 300):
                errors[identifier] = "Enter a reminder title of up to 300 characters."
            final_title = (reminder_title.strip() if isinstance(reminder_title, str) and reminder_title.strip() else proposal["title"])
            dedupe_key = (value, reconciliation.clean(final_title).casefold())
            if identifier not in errors and value and dedupe_key in accepted_reminder_keys:
                errors[identifier] = "A reminder with the same title and date is already included."
            elif value:
                accepted_reminder_keys.add(dedupe_key)
        elif scheduled_at is not None or reminder_title is not None:
            errors[identifier] = "Removed reminders must not include edits."
        reminder_change = {key: proposal[key] for key in ("id", "key", "field_id", "title", "raw_date")}
        reminder_change.update(action=decision["action"], date=value if decision["action"] == "accept" else None)
        if isinstance(reminder_title, str) and reminder_title.strip():
            reminder_change["title"] = reminder_title.strip()
        if scheduled_at is not None:
            reminder_change["scheduled_at"] = scheduled_at
        reminder_changes.append(reminder_change)
    if reminder_ids != set(offered):
        errors["review"] = "Some reminder proposals are missing. Reload review."
    if errors:
        raise BatchValidationError(errors)
    return {"reminder_changes": reminder_changes, "expected": expected, "profile_patch": profile_patch, "item_changes": list(item_changes.values()),
            "field_changes": field_changes, "title": title.strip() if title is not None else None,
            "category": category, "receipt_id": receipt_id_for(document["id"]),
            "receipt": str(body["request_id"]) + ":" + digest(body)}


def save(client, owner, document_id, body, account_email=None, now=None):
    document, trusted, fields = reconciliation.document_review(client, owner, document_id, account_email)
    receipt = str(body["request_id"]) + ":" + digest(body)
    existing = read_receipt(client, document)
    if existing:
        parts = existing.split(":")
        # The database appends a digest of the exact validated SQL plan. The
        # HTTP request digest is the prefix used to recognize a committed retry.
        if not re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}:[0-9a-f]{64}:[0-9a-f]{64}", existing):
            raise reconciliation.ReconciliationChanged()
        if ":".join(parts[:2]) == receipt:
            return {"saved": True, "replayed": True}
        if parts[0] == str(body["request_id"]):
            raise reconciliation.ReconciliationChanged()
    plan = prepare(document, trusted, fields, body, now)
    result = client.rpc("save_document_review", {"p_document_id": document_id, "p_plan": plan}).execute().data
    if not isinstance(result, dict) or result.get("saved") is not True:
        raise RuntimeError("Database did not confirm atomic review save")
    if result.get("replayed") is True:
        return result
    current_cat = reconciliation.category(reconciliation.CURRENT_CATEGORY, trusted.family_id)
    by_id = {row["id"]: row for row in public_fields(fields) if row["field_name"] not in CLASSIFICATION}
    saved_profile_fields = sorted(plan["profile_patch"].keys())
    saved_item_fields = sorted({
        change["row"]["label"]
        for change in plan["item_changes"]
        if change["row"]["category"] == current_cat
    })
    document_only_fields = sorted({
        by_id[str(change["field_id"])]["field_name"]
        for change in body["changes"]
        if change["action"] == "accept"
        and str(change["field_id"]) in by_id
        and reconciliation.compare(trusted, document, by_id[str(change["field_id"])], fields) is None
    })
    return {
        **result,
        "saved_profile_fields": saved_profile_fields,
        "saved_item_fields": saved_item_fields,
        "document_only_fields": document_only_fields,
    }
