from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

NotificationType = Literal[
    "document_processing_started",
    "document_ready_for_review",
    "document_analyzed",
    "document_processing_failed",
]

ALLOWED_ACTION_ROUTES = frozenset({"/documents", "/documents/review", "/documents/viewer"})


class NotificationCreate(BaseModel):
    event_key: str = Field(min_length=1, max_length=240)
    type: NotificationType
    title: str = Field(min_length=1, max_length=160)
    message: str = Field(min_length=1, max_length=500)
    document_id: UUID | None = None
    action_label: str | None = Field(default=None, max_length=60)
    action_route: str | None = Field(default=None, max_length=120)

    @field_validator("event_key", "title", "message")
    @classmethod
    def strip_required(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("Field cannot be empty.")
        return cleaned

    @field_validator("action_label")
    @classmethod
    def strip_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        return cleaned or None

    @field_validator("action_route")
    @classmethod
    def validate_route(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if value not in ALLOWED_ACTION_ROUTES:
            raise ValueError("Unsupported notification action route.")
        return value


class NotificationOut(BaseModel):
    id: str
    event_key: str
    type: NotificationType
    title: str
    message: str
    document_id: str | None = None
    action_label: str | None = None
    action_route: str | None = None
    read_at: datetime | None = None
    created_at: datetime


class NotificationListOut(BaseModel):
    items: list[NotificationOut]
    unread_count: int
