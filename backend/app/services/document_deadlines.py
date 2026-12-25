"""Grounded, future-only reminder candidates and document expiry status."""
from datetime import date, datetime, time, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import re
from uuid import UUID
import hashlib

from app.services.document_intelligence import public_fields
from app.services.rule_intelligence.deadlines import DEADLINE_LABELS, EXPIRY_FIELDS
from app.services.rule_intelligence.normalization import normalize, normalize_date, location_key


def current_time(zone=None):
    """Use the device's civil time when supplied; otherwise server local time."""
    if zone:
        try:
            return datetime.now(ZoneInfo(zone))
        except (ValueError, ZoneInfoNotFoundError):
            pass
    return datetime.now().astimezone()


def reminder_id(document_id, key):
    return str(UUID(hashlib.sha256(f"elivo:deadline:{document_id}:{key}".encode()).hexdigest()[:32]))


def date_value(row):
    normalized = normalize_date(row.get("normalized_value") or row["field_value"])
    return normalized.value if normalized else None


def expiry_date(fields):
    """Prefer overall expiry; for separate licence classes use the last validity."""
    dates = [(row["field_name"], date_value(row)) for row in public_fields(fields)
             if row["field_name"] in EXPIRY_FIELDS and row["review_status"] != "dismissed"]
    overall = [value for name, value in dates if name == "expiry_date" and value]
    return min(overall) if overall else max((value for _, value in dates if value), default=None)


def future_date(day, clock=None, now=None):
    if not valid_date(day):
        return False
    now = now or current_time()
    target = date.fromisoformat(day)
    if target != now.date():
        return target > now.date()
    # A same-day event is a reminder candidate only with a known future clock
    # time. Date-only deadlines remain displayed as document information.
    if not clock:
        return False
    try:
        local = datetime.combine(target, time.fromisoformat(clock), tzinfo=now.tzinfo)
        return local.astimezone(timezone.utc) > now.astimezone(timezone.utc)
    except ValueError:
        return False


def _value(fields, name):
    row = next((f for f in fields if f["field_name"] == name and f["review_status"] != "dismissed"), None)
    return (row.get("normalized_value") or row["field_value"]) if row else None


def _clock(fields, name, only_date):
    names = (f"event_time:{name}",)
    if name == "journey_date":
        names = ("departure_time", "boarding_time", *names)
    if only_date:
        names = (*names, "event_time")
    for field in names:
        raw = _value(fields, field)
        if raw:
            value = normalize("time", raw)
            return (value.value if value else None), raw
    return None, None


def _title(kind, name, fields):
    document_type = kind.replace("_", " ").title() if kind and kind not in {"other", "general_document", "personal_document"} else None
    if name == "journey_date":
        transport = {"bus_ticket": "Bus", "train_ticket": "Train", "flight_ticket": "Flight"}.get(kind)
        destination = _value(fields, "destination")
        title = f"{transport} Journey" if transport else "Journey"
        return f"{title} to {destination}" if location_key(destination) else title
    label = DEADLINE_LABELS[name]
    if name == "event_date":
        context = _value(fields, "event_context")
        return f"{context.title()} Reminder" if context else "Upcoming Event"
    if name in {"non_transport_valid_until", "transport_valid_until", "insurance_valid_until", "fitness_valid_until"}:
        return label
    if document_type:
        return f"{document_type} {label}"
    return {"deadline": "Upcoming Deadline", "due_date": "Upcoming Due Date"}.get(name, label)


def proposals(document, fields, now=None):
    now = now or current_time()
    decisions = document.get("reviewed_deadlines") or {}
    public = public_fields(fields)
    kind = _value(public, "document_subtype") or _value(public, "document_classification")
    parent = _value(public, "document_parent_classification") or kind
    # Financial statement and receipt period boundaries do not represent an
    # actionable event. Explicit due dates and expiry/renewal remain eligible.
    period_documents = {"bank_statement", "receipt", "invoice", "utility_bill", "tax_document", "medical_report"}
    candidates = [row for row in public if row["field_name"] in DEADLINE_LABELS and row["review_status"] != "dismissed"
                  and not (parent in period_documents and row["field_name"] in {"effective_date", "end_date"})]
    specific_dates = {date_value(row) for row in candidates if row["field_name"] != "event_date"}
    result = {}
    for row in candidates:
        name = row["field_name"]
        value = date_value(row)
        if name == "event_date" and value in specific_dates:
            continue
        clock, raw_time = _clock(public, name, len(candidates) == 1)
        if not future_date(value, clock, now):
            continue
        key = f"{name}:{row['field_value']}"
        if key in decisions or key in result:
            continue
        title = _title(kind, name, public)[:250]
        proposal = {"id": reminder_id(document["id"], key), "key": key,
                    "field_id": row["id"], "title": title, "date": value, "raw_date": row["field_value"]}
        if raw_time is not None:
            proposal.update(time=clock, raw_time=raw_time)
        result[key] = proposal
    return list(result.values())


def valid_date(value):
    try:
        return isinstance(value, str) and date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def valid_schedule(value, day):
    """An explicit wall-clock time with its UTC offset on the accepted day."""
    if not isinstance(value, str) or not re.fullmatch(
            r"\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:00(?:[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00|Z)", value):
        return False
    try:
        return datetime.fromisoformat(value).date().isoformat() == day
    except ValueError:
        return False


def future_schedule(day, scheduled_at, now=None):
    now = now or current_time()
    if scheduled_at is None:
        return future_date(day, now=now)
    return valid_schedule(scheduled_at, day) and datetime.fromisoformat(scheduled_at).astimezone(timezone.utc) > now.astimezone(timezone.utc)
