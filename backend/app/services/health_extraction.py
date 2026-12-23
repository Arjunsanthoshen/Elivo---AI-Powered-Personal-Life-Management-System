import logging

from google import genai
from google.genai import types

from app.core.config import get_settings
from app.core.supabase import get_service_client
from app.schemas.health import ExtractionPayload
from app.services.text_extraction import ExtractedPage, extract_pages
from app.services.health_gemini_privacy import AnalysisUnavailable, check_gemini_eligibility, analysis_input_fits
from app.services.document_extraction import (
    owned_document, is_legacy_health_document, transition_status, extract_owned_pages, save_extracted_pages,
)

logger = logging.getLogger(__name__)

EXTRACTION_SYSTEM_PROMPT = """You are a medical lab-report parser.
Extract only factual measurements present in the provided report text.
Return strict JSON matching this exact schema:
{
  "measurements": [
    {
      "measurement_name": "string",
      "numeric_value": number | null,
      "text_value": "string | null",
      "unit": "string | null",
      "measured_on": "YYYY-MM-DD | null"
    }
  ]
}
Rules:
- Put numeric lab values in numeric_value and leave text_value null.
- Put qualitative/non-numeric findings (e.g., "20/20", "Negative", "Normal") in text_value and leave numeric_value null.
- Never invent values or dates not present in the text.
- Output valid JSON only, with no markdown fences or extra commentary."""


def extract_text_from_bytes(file_bytes: bytes, mime_type: str) -> str:
    """Existing health pipeline consumes the shared page-level extractor."""
    return "\n\n".join(page.text for page in extract_pages(file_bytes, mime_type))


def parse_measurements_with_gemini(pages: list[ExtractedPage]) -> ExtractionPayload:
    """Send extracted text only to Gemini API and validate JSON output with Pydantic."""
    # Health reports require explicit approval before using Gemini.
    check_gemini_eligibility(pages)
    if not analysis_input_fits(pages):
        raise AnalysisUnavailable("Health report exceeds the structured extraction limit.")
    extracted_text = "\n\n".join(page.text for page in pages)
    settings = get_settings()
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured on the server.")

    if not extracted_text.strip():
        return ExtractionPayload(measurements=[])

    client = genai.Client(api_key=settings.gemini_api_key)
    response = client.models.generate_content(
        model=settings.gemini_model,
        contents=f"{EXTRACTION_SYSTEM_PROMPT}\n\nReport Text:\n{extracted_text}",
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            temperature=0.0,
        ),
    )

    raw_json = (response.text or "").strip()
    if not raw_json:
        raise ValueError("Gemini API returned an empty extraction response.")

    return ExtractionPayload.model_validate_json(raw_json)


def run_health_extraction(
    document_id: str,
    owner_user_id: str,
    storage_path: str,
    mime_type: str,
) -> None:
    """Background extraction pipeline: PyMuPDF/PaddleOCR -> Gemini -> health_measurements."""
    service = get_service_client()
    claimed = False
    try:
        document = owned_document(service, owner_user_id, document_id)
        if (not is_legacy_health_document(document) or document["storage_path"] != storage_path
                or document["mime_type"] != mime_type):
            raise ValueError("Health document metadata changed.")
        previous = document["processing_status"]
        if previous not in {"uploaded", "failed"}:
            return
        claimed = transition_status(service, document, previous, "processing")
        if not claimed:
            return
        pages = extract_owned_pages(service, document)
        try:
            save_extracted_pages(service, document, pages)
        except Exception:
            logger.exception("Could not persist page text for document_id=%s", document_id)
        payload = parse_measurements_with_gemini(pages)

        if payload.measurements:
            rows = [
                {
                    "owner_user_id": owner_user_id,
                    "source_document_id": document_id,
                    "measurement_name": item.measurement_name.strip(),
                    "numeric_value": item.numeric_value,
                    "text_value": item.text_value,
                    "unit": item.unit,
                    "measured_on": item.measured_on.isoformat() if item.measured_on else None,
                    "review_status": "pending",
                }
                for item in payload.measurements
            ]
            service.table("health_measurements").insert(rows).execute()

        transition_status(service, document, "processing", "completed")
    except Exception as exc:
        logger.warning("Health extraction failed for document_id=%s (%s)", document_id, type(exc).__name__)
        if claimed:
            try:
                transition_status(service, document, "processing", "failed")
            except Exception:
                logger.exception("Failed to mark document_id=%s as failed", document_id)
