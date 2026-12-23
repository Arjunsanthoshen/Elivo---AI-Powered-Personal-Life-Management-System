"""Privacy gate for the existing Gemini-based Health measurement parser."""
import hashlib
import json

from app.core.config import get_settings
from app.services.text_extraction import ExtractedPage

MAX_INPUT_CHARS = 100_000


class AnalysisUnavailable(Exception):
    pass


def page_payload(pages: list[ExtractedPage]) -> str:
    return json.dumps(
        [{"page_number": page.page_number, "text": page.text} for page in pages],
        ensure_ascii=False, separators=(",", ":"),
    )


def synthetic_digest(pages: list[ExtractedPage]) -> str:
    return hashlib.sha256(page_payload(pages).encode()).hexdigest()


def check_gemini_eligibility(pages: list[ExtractedPage]) -> None:
    settings = get_settings()
    if settings.health_gemini_mode == "paid":
        return
    allowed = {value.strip().lower() for value in settings.health_gemini_synthetic_sha256.split(",")}
    if settings.health_gemini_mode == "synthetic" and synthetic_digest(pages) in allowed:
        return
    raise AnalysisUnavailable("Health Gemini processing is disabled or this synthetic text is not approved.")


def analysis_input_fits(pages: list[ExtractedPage]) -> bool:
    return bool(pages) and len(page_payload(pages)) <= MAX_INPUT_CHARS
