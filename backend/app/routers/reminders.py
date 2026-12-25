from datetime import datetime, timezone
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.core.supabase import AuthenticatedUser, get_current_user, get_user_client
from app.schemas.reminders import ReminderCreate, ReminderOut, ReminderUpdate
from app.services.reminders import is_duplicate, state

router = APIRouter(prefix="/api/reminders", tags=["Reminders"])
DUPLICATE = "Reminder already exists."
FIELDS = "id,title,due_date,reminder_at,description,status,family_profile_id,source_document_id,reminder_type"


def _owned_rows(client, user_id):
    return client.table("reminders").select(FIELDS).eq("owner_user_id", user_id).execute().data or []


def _family(client, user_id, family_id):
    if not family_id:
        return
    rows = (client.table("family_profiles").select("id").eq("owner_user_id", user_id)
            .eq("id", family_id).limit(1).execute().data or [])
    if not rows:
        raise HTTPException(404, "Family profile not found for this user.")


def _out(row, today=None):
    today = today or datetime.now(timezone.utc).date()
    return ReminderOut(**row, state=state(row["due_date"], row.get("status") or "active", today))


@router.get("", response_model=list[ReminderOut])
def list_reminders(user: Annotated[AuthenticatedUser, Depends(get_current_user)],
                   state_filter: str | None = Query(default=None, alias="state")):
    client = get_user_client(user.access_token)
    if state_filter not in (None, "upcoming", "overdue", "completed"):
        raise HTTPException(422, "State must be upcoming, overdue, or completed.")
    today = datetime.now(timezone.utc).date()
    rows = _owned_rows(client, user.id)
    items = [_out(row, today) for row in rows]
    if state_filter:
        items = [item for item in items if item.state == state_filter]
    return sorted(items, key=lambda item: (item.due_date, item.title.casefold()))


@router.post("", response_model=ReminderOut, status_code=status.HTTP_201_CREATED)
def create_reminder(body: ReminderCreate, response: Response,
                    user: Annotated[AuthenticatedUser, Depends(get_current_user)]):
    client = get_user_client(user.access_token)
    _family(client, user.id, body.family_profile_id)
    if any(is_duplicate(row, body.title, body.due_date, body.family_profile_id) for row in _owned_rows(client, user.id)):
        raise HTTPException(409, DUPLICATE)
    payload = {"owner_user_id": user.id, **body.model_dump(mode="json")}
    try:
        rows = client.table("reminders").insert(payload).execute().data or []
    except Exception as exc:
        if getattr(exc, "code", None) == "23505" or "23505" in str(exc):
            raise HTTPException(409, DUPLICATE) from None
        raise
    if not rows:
        raise HTTPException(502, "Could not create reminder.")
    response.headers["Cache-Control"] = "no-store"
    return _out(rows[0])


@router.patch("/{reminder_id}", response_model=ReminderOut)
def update_reminder(reminder_id: UUID, body: ReminderUpdate, response: Response,
                    user: Annotated[AuthenticatedUser, Depends(get_current_user)]):
    client = get_user_client(user.access_token)
    rows = _owned_rows(client, user.id)
    current = next((row for row in rows if row["id"] == str(reminder_id)), None)
    if not current:
        raise HTTPException(404, "Reminder not found.")
    changes = body.model_dump(exclude_unset=True, mode="json")
    title = changes.get("title", current["title"])
    due_date = changes.get("due_date", current["due_date"])
    if any(is_duplicate(row, title, due_date, current.get("family_profile_id"), current["id"]) for row in rows):
        raise HTTPException(409, DUPLICATE)
    try:
        updated = (client.table("reminders").update(changes).eq("owner_user_id", user.id)
                   .eq("id", str(reminder_id)).execute().data or [])
    except Exception as exc:
        if getattr(exc, "code", None) == "23505" or "23505" in str(exc):
            raise HTTPException(409, DUPLICATE) from None
        raise
    if not updated:
        raise HTTPException(404, "Reminder not found.")
    response.headers["Cache-Control"] = "no-store"
    return _out(updated[0])


@router.delete("/{reminder_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_reminder(reminder_id: UUID, user: Annotated[AuthenticatedUser, Depends(get_current_user)]):
    client = get_user_client(user.access_token)
    deleted = (client.table("reminders").delete().eq("owner_user_id", user.id)
               .eq("id", str(reminder_id)).execute().data or [])
    if not deleted:
        raise HTTPException(404, "Reminder not found.")
    return Response(status_code=204)
