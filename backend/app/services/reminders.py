"""Shared reminder normalization and calendar-state rules."""
import unicodedata
from datetime import date, datetime


def normalize_title(value: str) -> str:
    normalized = unicodedata.normalize("NFKC", value)
    normalized = "".join(
        " " if char in "-‐‑–—/_" else "" if unicodedata.category(char).startswith("P") else char
        for char in normalized
    )
    return " ".join(normalized.split()).lower()


def parse_due_date(value) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def state(due_date, status: str, today: date) -> str:
    if status == "completed":
        return "completed"
    return "overdue" if parse_due_date(due_date) < today else "upcoming"


def is_duplicate(existing: dict, title: str, due_date, family_profile_id=None, exclude_id=None) -> bool:
    return (existing.get("id") != exclude_id
            and existing.get("family_profile_id") == family_profile_id
            and parse_due_date(existing["due_date"]) == parse_due_date(due_date)
            and normalize_title(existing.get("title") or "") == normalize_title(title))
