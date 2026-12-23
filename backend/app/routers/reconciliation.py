"""Authenticated, explicit acceptance of document-derived profile information."""
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from app.core.supabase import AuthenticatedUser, get_current_user, get_user_client
from app.services.document_extraction import DocumentNotFound
from app.services import profile_reconciliation as reconciliation
from app.services import document_review_batch as batch
import logging

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/reconciliation", tags=["Profile Reconciliation"])


class Decision(BaseModel):
    document_id: UUID
    field_id: UUID
    token: str = Field(min_length=64, max_length=64)
    decision: Literal["accept", "retain"]
    value: str | None = Field(default=None, max_length=500)


def unavailable(exc):
    if isinstance(exc, DocumentNotFound):
        return HTTPException(404, "Document or profile information unavailable.")
    if isinstance(exc, reconciliation.ReconciliationChanged):
        return HTTPException(409, "The document or trusted information changed. Refresh and review again.")
    logger.warning("Reconciliation failed: %s (code=%s)", type(exc).__name__, getattr(exc, "code", None))
    return HTTPException(503, "Could not reconcile profile information. Retry later.")


@router.get("")
def suggestions(response: Response, user: Annotated[AuthenticatedUser, Depends(get_current_user)],
                family_profile_id: UUID | None = None):
    response.headers["Cache-Control"] = "no-store"
    try:
        return reconciliation.all_suggestions(get_user_client(user.access_token), user.id,
                                              str(family_profile_id) if family_profile_id else None, user.email)
    except Exception as exc:
        raise unavailable(exc) from None


@router.get("/documents/{document_id}")
def document_suggestions(document_id: UUID, response: Response,
                         user: Annotated[AuthenticatedUser, Depends(get_current_user)]):
    response.headers["Cache-Control"] = "no-store"
    try:
        return reconciliation.review_document(get_user_client(user.access_token), user.id, str(document_id), user.email)
    except Exception as exc:
        raise unavailable(exc) from None


@router.get("/trusted")
def trusted(response: Response, user: Annotated[AuthenticatedUser, Depends(get_current_user)],
            family_profile_id: UUID | None = None):
    response.headers["Cache-Control"] = "no-store"
    try:
        return reconciliation.trusted_items(get_user_client(user.access_token), user.id,
                                            str(family_profile_id) if family_profile_id else None, user.email)
    except Exception as exc:
        raise unavailable(exc) from None


@router.post("/resolve")
def resolve(body: Decision, response: Response, user: Annotated[AuthenticatedUser, Depends(get_current_user)]):
    response.headers["Cache-Control"] = "no-store"
    try:
        return reconciliation.resolve(get_user_client(user.access_token), user.id, str(body.document_id),
                                      str(body.field_id), body.token, body.decision, body.value, user.email)
    except reconciliation.InvalidValue:
        raise HTTPException(422, "Enter a valid, unambiguous value before accepting.") from None
    except ValueError:
        # Includes a failed compare-and-set on a document review row.
        raise HTTPException(409, "The value is invalid or the review changed. Refresh and review again.") from None
    except Exception as exc:
        raise unavailable(exc) from None


class BatchField(BaseModel):
    model_config = ConfigDict(extra="forbid")
    field_id: UUID
    action: Literal["accept", "remove"]
    value: str | None = Field(default=None, max_length=2000)
    replace: bool = Field(default=False, strict=True)


class BatchReview(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    snapshot: str = Field(pattern=r"^[0-9a-f]{64}$")
    changes: list[BatchField] = Field(max_length=10000)
    title: str | None = Field(default=None, max_length=200)
    category: str | None = Field(default=None, max_length=32)


@router.post("/documents/{document_id}/save")
def save_review(document_id: UUID, body: BatchReview, response: Response,
                user: Annotated[AuthenticatedUser, Depends(get_current_user)]):
    response.headers["Cache-Control"] = "no-store"
    try:
        return batch.save(get_user_client(user.access_token), user.id, str(document_id), body.model_dump(mode="json"), user.email)
    except batch.BatchValidationError as exc:
        raise HTTPException(422, {"message": str(exc), "fields": exc.errors}) from None
    except Exception as exc:
        if getattr(exc, "code", None) in {"22023", "22P02", "22007", "22008"}:
            raise HTTPException(422, "Invalid review transaction. Reload and check your edits.") from None
        if getattr(exc, "code", None) == "42501":
            raise HTTPException(403, "Insufficient permissions to save this review.") from None
        if getattr(exc, "code", None) == "40001":
            raise HTTPException(409, "The document or trusted values changed. Reload and review again.") from None
        if getattr(exc, "code", None) in {"PGRST202", "42883"}:
            raise HTTPException(503, "Atomic review saving is unavailable. Install the Supabase review transaction function.") from None
        raise unavailable(exc) from None
