import io
import logging
import tempfile
from functools import lru_cache

import pymupdf
from google import genai
from google.genai import types
from paddleocr import PaddleOCR

from app.core.config import get_settings
from app.core.supabase import get_service_client
from app.schemas.health import ExtractionPayload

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


@lru_cache
def _get_ocr() -> PaddleOCR:
    return PaddleOCR(use_angle_cls=True, lang="en", show_log=False)


def _run_paddle_ocr_on_image_bytes(image_bytes: bytes) -> str:
    ocr = _get_ocr()
    with tempfile.NamedTemporaryFile(suffix=".png", delete=True) as tmp:
        tmp.write(image_bytes)
        tmp.flush()
        result = ocr.ocr(tmp.name, cls=True)

    lines: list[str] = []
    for page in result or []:
        for entry in page or []:
            if len(entry) >= 2 and entry[1]:
                text = str(entry[1][0]).strip()
                if text:
                    lines.append(text)
    return "\n".join(lines)


def extract_text_from_bytes(file_bytes: bytes, mime_type: str) -> str:
    """Extract text via PyMuPDF for digital PDFs and PaddleOCR for scanned PDFs/images."""
    if mime_type == "application/pdf":
        doc = pymupdf.open(stream=file_bytes, filetype="pdf")
        try:
            digital_pages = [page.get_text("text").strip() for page in doc]
            digital_text = "\n\n".join(page for page in digital_pages if page)
            if len(digital_text.strip()) >= 30:
                return digital_text

            # Fallback to PaddleOCR for scanned PDFs
            ocr_pages: list[str] = []
            for page in doc:
                pix = page.get_pixmap(dpi=200)
                png_bytes = pix.tobytes("png")
                page_text = _run_paddle_ocr_on_image_bytes(png_bytes)
                if page_text:
                    ocr_pages.append(page_text)
            return "\n\n".join(ocr_pages)
        finally:
            doc.close()

    # JPEG / PNG image path
    return _run_paddle_ocr_on_image_bytes(io.BytesIO(file_bytes).getvalue())


def parse_measurements_with_gemini(extracted_text: str) -> ExtractionPayload:
    """Send extracted text only to Gemini API and validate JSON output with Pydantic."""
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
    settings = get_settings()
    service = get_service_client()

    try:
        service.table("documents").update({"processing_status": "processing"}).eq(
            "id", document_id
        ).eq("owner_user_id", owner_user_id).execute()

        file_bytes = service.storage.from_(settings.supabase_health_bucket).download(storage_path)
        if not file_bytes:
            raise ValueError("Downloaded file is empty.")

        extracted_text = extract_text_from_bytes(file_bytes, mime_type)
        payload = parse_measurements_with_gemini(extracted_text)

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

        service.table("documents").update({"processing_status": "completed"}).eq(
            "id", document_id
        ).eq("owner_user_id", owner_user_id).execute()
    except Exception:
        logger.exception("Health extraction failed for document_id=%s", document_id)
        try:
            service.table("documents").update({"processing_status": "failed"}).eq(
                "id", document_id
            ).eq("owner_user_id", owner_user_id).execute()
        except Exception:
            logger.exception("Failed to mark document_id=%s as failed", document_id)
