from datetime import datetime, timezone
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.core.supabase import AuthenticatedUser, get_current_user, get_user_client
from app.schemas.notifications import NotificationCreate, NotificationListOut, NotificationOut

router = APIRouter(prefix="/api/notifications", tags=["Notifications"])
FIELDS = "id,event_key,type,title,message,document_id,action_label,action_route,read_at,created_at"
MAX_NOTIFICATIONS = 100


def _owned_rows(client, user_id: str, limit: int = MAX_NOTIFICATIONS) -> list[dict]:
    return (
        client.table("notifications")
        .select(FIELDS)
        .eq("owner_user_id", user_id)
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
        .data
        or []
    )


def _find_by_event_key(client, user_id: str, event_key: str) -> dict | None:
    rows = (
        client.table("notifications")
        .select(FIELDS)
        .eq("owner_user_id", user_id)
        .eq("event_key", event_key)
        .limit(1)
        .execute()
        .data
        or []
    )
    return rows[0] if rows else None


def _ensure_document_owner(client, user_id: str, document_id: UUID | None) -> None:
    if document_id is None:
        return
    rows = (
        client.table("documents")
        .select("id")
        .eq("owner_user_id", user_id)
        .eq("id", str(document_id))
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        raise HTTPException(404, "Document not found for this user.")


@router.get("", response_model=NotificationListOut)
def list_notifications(
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    limit: int = Query(default=50, ge=1, le=MAX_NOTIFICATIONS),
):
    client = get_user_client(user.access_token)
    rows = _owned_rows(client, user.id, limit=limit)
    items = [NotificationOut(**row) for row in rows]
    unread_count = sum(1 for item in items if item.read_at is None)
    response.headers["Cache-Control"] = "no-store"
    return NotificationListOut(items=items, unread_count=unread_count)


@router.post("", response_model=NotificationOut, status_code=status.HTTP_201_CREATED)
def create_notification(
    body: NotificationCreate,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
):
    client = get_user_client(user.access_token)
    _ensure_document_owner(client, user.id, body.document_id)
    existing = _find_by_event_key(client, user.id, body.event_key)
    if existing:
        response.status_code = status.HTTP_200_OK
        response.headers["Cache-Control"] = "no-store"
        return NotificationOut(**existing)
    payload = {
        "owner_user_id": user.id,
        **body.model_dump(mode="json"),
    }
    try:
        rows = client.table("notifications").insert(payload).execute().data or []
    except Exception as exc:
        if getattr(exc, "code", None) == "23505" or "23505" in str(exc):
            existing = _find_by_event_key(client, user.id, body.event_key)
            if existing:
                response.status_code = status.HTTP_200_OK
                response.headers["Cache-Control"] = "no-store"
                return NotificationOut(**existing)
        raise
    if not rows:
        raise HTTPException(502, "Could not create notification.")
    response.headers["Cache-Control"] = "no-store"
    return NotificationOut(**rows[0])


@router.patch("/{notification_id}/read", response_model=NotificationOut)
def mark_notification_read(
    notification_id: UUID,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
):
    client = get_user_client(user.access_token)
    now_iso = datetime.now(timezone.utc).isoformat()
    updated = (
        client.table("notifications")
        .update({"read_at": now_iso})
        .eq("owner_user_id", user.id)
        .eq("id", str(notification_id))
        .execute()
        .data
        or []
    )
    if not updated:
        raise HTTPException(404, "Notification not found.")
    response.headers["Cache-Control"] = "no-store"
    return NotificationOut(**updated[0])


@router.post("/read-all", response_model=NotificationListOut)
def mark_all_notifications_read(
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
):
    client = get_user_client(user.access_token)
    now_iso = datetime.now(timezone.utc).isoformat()
    (
        client.table("notifications")
        .update({"read_at": now_iso})
        .eq("owner_user_id", user.id)
        .is_("read_at", "null")
        .execute()
    )
    rows = _owned_rows(client, user.id)
    response.headers["Cache-Control"] = "no-store"
    return NotificationListOut(items=[NotificationOut(**row) for row in rows], unread_count=0)


@router.post("/documents/{document_id}/read", response_model=NotificationListOut)
def mark_document_notifications_read(
    document_id: UUID,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
):
    client = get_user_client(user.access_token)
    now_iso = datetime.now(timezone.utc).isoformat()
    (
        client.table("notifications")
        .update({"read_at": now_iso})
        .eq("owner_user_id", user.id)
        .eq("document_id", str(document_id))
        .is_("read_at", "null")
        .execute()
    )
    rows = _owned_rows(client, user.id)
    items = [NotificationOut(**row) for row in rows]
    unread_count = sum(1 for item in items if item.read_at is None)
    response.headers["Cache-Control"] = "no-store"
    return NotificationListOut(items=items, unread_count=unread_count)


@router.delete("/{notification_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_notification(
    notification_id: UUID,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
):
    client = get_user_client(user.access_token)
    deleted = (
        client.table("notifications")
        .delete()
        .eq("owner_user_id", user.id)
        .eq("id", str(notification_id))
        .execute()
        .data
        or []
    )
    if not deleted:
        raise HTTPException(404, "Notification not found.")
    return Response(status_code=204)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def clear_notifications(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
):
    client = get_user_client(user.access_token)
    client.table("notifications").delete().eq("owner_user_id", user.id).execute()
    return Response(status_code=204)
