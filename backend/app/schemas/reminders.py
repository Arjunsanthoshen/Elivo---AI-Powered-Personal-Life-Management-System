from datetime import date, datetime, timezone
from pydantic import BaseModel, Field, field_validator


def _preserve_explicit_midnight_utc(value: datetime | None) -> datetime | None:
    """Distinguish explicit wall-clock times (e.g. 05:30 IST) from 00:00:00.000Z placeholders."""
    if value is None or value.tzinfo is None:
        return value
    offset = value.utcoffset()
    utc_value = value.astimezone(timezone.utc)
    if (offset is not None and offset.total_seconds() != 0
            and utc_value.hour == 0 and utc_value.minute == 0
            and utc_value.second == 0 and utc_value.microsecond == 0):
        return value.replace(microsecond=1000)
    return value


class ReminderCreate(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    due_date: date
    reminder_at: datetime | None = None
    description: str | None = None
    family_profile_id: str | None = None
    reminder_type: str = "custom"

    @field_validator("reminder_at")
    @classmethod
    def mark_explicit_midnight_utc(cls, value: datetime | None) -> datetime | None:
        return _preserve_explicit_midnight_utc(value)

    @field_validator("title")
    @classmethod
    def trim_title(cls, value):
        value = " ".join(value.split())
        if not value:
            raise ValueError("Enter a reminder title.")
        return value


class ReminderUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    due_date: date | None = None
    reminder_at: datetime | None = None
    description: str | None = None
    status: str | None = None

    @field_validator("reminder_at")
    @classmethod
    def mark_explicit_midnight_utc(cls, value: datetime | None) -> datetime | None:
        return _preserve_explicit_midnight_utc(value)

    @field_validator("title")
    @classmethod
    def trim_title(cls, value):
        if value is None:
            return value
        value = " ".join(value.split())
        if not value:
            raise ValueError("Enter a reminder title.")
        return value

    @field_validator("status")
    @classmethod
    def valid_status(cls, value):
        if value is not None and value not in {"active", "completed"}:
            raise ValueError("Status must be active or completed.")
        return value


class ReminderOut(BaseModel):
    id: str
    title: str
    due_date: date
    reminder_at: datetime | None = None
    description: str | None = None
    status: str
    family_profile_id: str | None = None
    source_document_id: str | None = None
    reminder_type: str
    state: str
