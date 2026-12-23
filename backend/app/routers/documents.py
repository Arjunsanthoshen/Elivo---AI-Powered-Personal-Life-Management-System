"""Authenticated text extraction for existing private Vault documents."""
import logging
from dataclasses import asdict
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response

from app.core.supabase import AuthenticatedUser, get_current_user, get_user_client, get_service_client
from app.services.document_categories import PENDING_CATEGORY, assign_pending_category
from app.services.document_extraction import (
    DocumentNotFound, owned_document, is_legacy_health_document, transition_status,
    extract_owned_pages, load_extracted_pages, save_extracted_pages, load_extraction_artifact, save_analysis_failure,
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
    if is_legacy_health_document(document) and previous != "completed":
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
            failure_state = "completed" if previous == "completed" and is_legacy_health_document(document) else "failed"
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
    reprocess: bool = False,
):
    """Classify completed page text and save grounded fields for review."""
    from app.services.document_intelligence import (
        analysis_current, analyze_pages, analysis_input_fits, field_rows, list_fields, public_fields, save_fields,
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
        return {"document_id": str(document_id), "analysis_status": "completed", "fields": public_fields(fields)}

    fields = list_fields(client, document)
    needs_analysis = reprocess or not analysis_current(fields)
    if not needs_analysis and document.get("document_type") != PENDING_CATEGORY:
        return completed(fields)

    # Current fields plus a pending category need only the category write.
    # Outdated fields must pass through the current classifier using cached text.
    pages = load_extracted_pages(service, document) if needs_analysis and not reprocess else None
    if needs_analysis and pages is None and not reprocess:
        raise HTTPException(409, "No extracted page text is available. Run text extraction first.")
    if pages is not None and not analysis_input_fits(pages):
        raise HTTPException(413, "Extracted text exceeds the analysis limit. Split the document into smaller files.")

    if not transition_status(service, document, "completed", "processing"):
        response.status_code = 202
        return {"document_id": str(document_id), "analysis_status": "processing"}
    failure = None
    try:
        # Recheck after claiming: a competing request may have finished between
        # our first read and the compare-and-set.
        fields = list_fields(client, document)
        if reprocess or not analysis_current(fields):
            if reprocess:
                # An explicit reprocess refreshes the OCR/text artifact from
                # the original owner-scoped file before reconciling fields.
                pages = extract_owned_pages(client, document)
                save_extracted_pages(service, document, pages)
            elif pages is None:
                pages = load_extracted_pages(service, document)
                if pages is None:
                    raise HTTPException(409, "No extracted page text is available. Run text extraction first.")
            if not analysis_input_fits(pages):
                raise HTTPException(413, "Extracted text exceeds the analysis limit. Split the document into smaller files.")
            analysis = analyze_pages(pages)
            fields = save_fields(service, document, field_rows(document, pages, analysis))
        assign_pending_category(service, document, fields)
        return completed(fields)
    except HTTPException:
        raise
    except Exception:
        failure = "local_analysis_failed"
        # Avoid logging private source text.
        logger.error("Local analysis failed for document_id=%s", document_id)
        raise HTTPException(503, "Structured extraction failed. Retry later.") from None
    finally:
        if failure:
            try:
                save_analysis_failure(service, document, failure)
            except Exception:
                logger.warning("Could not persist analysis failure for document_id=%s", document_id)
        # Part 1 remains complete even when Part 2 fails. Repeating the analyze
        # request retries the second stage without repeating OCR.
        try:
            restored = transition_status(service, document, "processing", "completed")
        except Exception:
            restored = False
        if not restored:
            logger.error("Could not restore text extraction status for document_id=%s", document_id)
            raise HTTPException(503, "Could not restore document processing status.") from None


@router.get("/{document_id}/processing")
def document_processing(
    document_id: UUID,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
):
    """Expose actual stage without returning extracted text to the status UI."""
    from app.services.document_intelligence import (
        CLASSIFICATION_FIELD, VERSION_FIELD, analysis_current, analysis_input_fits,
    )
    from app.services.text_extraction import ExtractedPage

    response.headers["Cache-Control"] = "no-store"
    client = get_user_client(user.access_token)
    document = _owned(client, user.id, document_id)
    state = document["processing_status"]
    result = {"document_id": str(document_id), "stage": "uploaded", "document_type": document.get("document_type")}
    if is_legacy_health_document(document) and state in {"uploaded", "failed", "processing"}:
        return {**result, "stage": "health_processing" if state == "processing" else "health_workflow"}
    if state == "uploaded":
        return result
    if state == "failed":
        return {**result, "stage": "extraction_failed"}
    if state == "completed":
        # Completed means the current rules finished reconciling all fields,
        # not merely that a classification row exists from an older release.
        rows = (client.table("document_fields").select("field_name,field_value")
                .eq("owner_user_id", user.id).eq("document_id", str(document_id))
                .in_("field_name", [CLASSIFICATION_FIELD, VERSION_FIELD]).limit(10).execute().data or [])
        if analysis_current(rows):
            stage = "text_ready" if document.get("document_type") == PENDING_CATEGORY else "completed"
            return {**result, "stage": stage}
    artifact = load_extraction_artifact(get_service_client(), document)
    if state == "processing":
        return {**result, "stage": "analyzing" if artifact else "extracting"}
    if not artifact:
        return result
    pages = [ExtractedPage(**page) for page in artifact["pages"]]
    if not analysis_input_fits(pages):
        return {**result, "stage": "analysis_blocked", "reason": "input_limit"}
    failure = artifact.get("analysis_failure")
    if failure in {"local_analysis_failed", "rate_limit", "invalid_response", "unavailable"}:
        return {**result, "stage": "analysis_failed", "reason": "local_analysis_failed"}
    return {**result, "stage": "text_ready"}


@router.post("/{document_id}/analyze/rules")
def analyze_document_rules(
    document_id: UUID,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
):
    """Return private local analysis of the existing extracted pages."""
    from app.services.rule_intelligence import analyze_pages
    from app.services.rule_intelligence.engine import MAX_TEXT_CHARS

    response.headers["Cache-Control"] = "no-store"
    document = _owned(get_user_client(user.access_token), user.id, document_id)
    if document["processing_status"] == "processing":
        response.status_code = 202
        return {"document_id": str(document_id), "analysis_status": "processing"}
    if document["processing_status"] != "completed":
        raise HTTPException(409, "Complete document text extraction first.")
    pages = load_extracted_pages(get_service_client(), document)
    if pages is None:
        raise HTTPException(409, "No extracted page text is available. Run text extraction first.")
    if sum(len(page.text) for page in pages) > MAX_TEXT_CHARS:
        raise HTTPException(413, "Extracted text exceeds the local analysis limit.")
    try:
        analysis = analyze_pages(pages)
    except Exception:
        logger.error("Local analysis failed for document_id=%s", document_id)
        raise HTTPException(422, "Local document analysis failed.") from None
    payload = asdict(analysis)
    payload["classification"]["effective_type"] = analysis.classification.effective_type
    return {"document_id": str(document_id), "analysis_status": "completed", **payload}
