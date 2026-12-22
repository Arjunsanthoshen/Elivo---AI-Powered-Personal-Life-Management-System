"""Authenticated text extraction for existing private Vault documents."""
import logging
from dataclasses import asdict
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response

from app.core.supabase import AuthenticatedUser, get_current_user, get_user_client, get_service_client
from app.services.document_extraction import (
    DocumentNotFound, owned_document, is_health_document, transition_status,
    extract_owned_pages, load_extracted_pages, save_extracted_pages,
)

router = APIRouter(prefix="/api/documents", tags=["Document Extraction"])
logger = logging.getLogger(__name__)


def _owned(client, user_id: str, document_id: UUID) -> dict:
    try:
        return owned_document(client, user_id, str(document_id))
    except DocumentNotFound as exc:
        raise HTTPException(404, "Document not found.") from exc


def _result(document: dict, state: str, pages=None) -> dict:
    return {"document_id": str(document["id"]), "processing_status": state,
            "pages": None if pages is None else [asdict(page) for page in pages]}


@router.post("/{document_id}/extract")
def extract_document(
    document_id: UUID,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
):
    response.headers["Cache-Control"] = "no-store"
    client = get_user_client(user.access_token)
    document = _owned(client, user.id, document_id)
    service = get_service_client()
    previous = document["processing_status"]
    if previous == "processing":
        response.status_code = 202
        return _result(document, "processing")
    if previous == "completed":
        pages = load_extracted_pages(service, document)
        if pages is not None:
            return _result(document, "completed", pages)
    if is_health_document(document) and previous != "completed":
        raise HTTPException(409, "Use the existing health extraction workflow for this document.")
    if previous not in {"uploaded", "failed", "completed"}:
        raise HTTPException(409, "Document is unavailable for extraction.")
    if not transition_status(service, document, previous, "processing"):
        response.status_code = 202
        return _result(document, "processing")

    try:
        # RLS is also enforced on the original storage object download.
        pages = extract_owned_pages(client, document)
        save_extracted_pages(service, document, pages)
        if not transition_status(service, document, "processing", "completed"):
            raise RuntimeError("Document changed during extraction.")
        return _result(document, "completed", pages)
    except Exception:
        logger.exception("Text extraction failed for document_id=%s", document_id)
        try:
            # A completed health record retains its existing measurement status.
            failure_state = "completed" if previous == "completed" and is_health_document(document) else "failed"
            transition_status(service, document, "processing", failure_state)
        except Exception:
            logger.exception("Could not update extraction status for document_id=%s", document_id)
        raise HTTPException(422, "Document text extraction failed. Retry after checking the file.")


@router.get("/{document_id}/text")
def get_document_text(
    document_id: UUID,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
):
    response.headers["Cache-Control"] = "no-store"
    document = _owned(get_user_client(user.access_token), user.id, document_id)
    pages = load_extracted_pages(get_service_client(), document) if document["processing_status"] == "completed" else None
    return _result(document, document["processing_status"], pages)


@router.post("/{document_id}/analyze")
def analyze_document(
    document_id: UUID,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
):
    """Classify completed page text and save grounded fields for review."""
    from google.genai.errors import APIError
    from app.services.document_intelligence import (
        AnalysisUnavailable, InvalidAnalysis, CLASSIFICATION_FIELD, analyze_pages,
        check_gemini_eligibility, field_rows, list_fields, save_fields,
    )

    response.headers["Cache-Control"] = "no-store"
    client = get_user_client(user.access_token)
    document = _owned(client, user.id, document_id)
    if document["processing_status"] == "processing":
        response.status_code = 202
        return {"document_id": str(document_id), "analysis_status": "processing"}
    if document["processing_status"] != "completed":
        raise HTTPException(409, "Complete document text extraction first.")

    service = get_service_client()

    def completed(fields: list[dict]) -> dict:
        return {"document_id": str(document_id), "analysis_status": "completed", "fields": fields}

    fields = list_fields(client, document)
    if any(field["field_name"] == CLASSIFICATION_FIELD for field in fields):
        return completed(fields)

    pages = load_extracted_pages(service, document)
    if pages is None:
        raise HTTPException(409, "No extracted page text is available. Run text extraction first.")
    try:
        check_gemini_eligibility(pages)
    except AnalysisUnavailable as exc:
        raise HTTPException(503, str(exc)) from None

    if not transition_status(service, document, "completed", "processing"):
        response.status_code = 202
        return {"document_id": str(document_id), "analysis_status": "processing"}
    try:
        # Recheck after claiming: a competing request may have finished between
        # our first read and the compare-and-set.
        fields = list_fields(client, document)
        if any(field["field_name"] == CLASSIFICATION_FIELD for field in fields):
            return completed(fields)
        analysis = analyze_pages(pages)
        return completed(save_fields(service, document, field_rows(document, pages, analysis)))
    except AnalysisUnavailable as exc:
        raise HTTPException(503, str(exc)) from None
    except InvalidAnalysis:
        raise HTTPException(502, "Structured extraction returned invalid or unsupported data. Retry later.") from None
    except APIError as exc:
        if exc.code == 429:
            raise HTTPException(429, "Gemini rate limit reached. Retry later.", headers={"Retry-After": "60"}) from None
        logger.warning("Gemini analysis API failure for document_id=%s (code=%s)", document_id, exc.code)
        raise HTTPException(503, "Gemini analysis is unavailable. Retry later.") from None
    except Exception:
        # Avoid logging model output or source text.
        logger.error("Structured extraction failed for document_id=%s", document_id)
        raise HTTPException(503, "Structured extraction failed. Retry later.") from None
    finally:
        # Part 1 remains complete even when Part 2 fails. Repeating the analyze
        # request retries the second stage without repeating OCR.
        try:
            restored = transition_status(service, document, "processing", "completed")
        except Exception:
            restored = False
        if not restored:
            logger.error("Could not restore text extraction status for document_id=%s", document_id)
            raise HTTPException(503, "Could not restore document processing status.") from None
