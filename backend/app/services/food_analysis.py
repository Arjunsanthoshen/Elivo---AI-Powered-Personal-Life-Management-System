import io
import logging

from google import genai
from google.genai import types
from PIL import Image, ImageOps

from app.core.config import get_settings
from app.schemas.food import FoodAnalysisPayload

logger = logging.getLogger(__name__)

FOOD_ANALYSIS_PROMPT = """You are a nutrition and calorie estimation assistant.
Analyze the provided meal photo and/or meal description and estimate the food items and calories.
Return strict JSON matching this exact schema:
{
  "items": [
    {
      "name": "string",
      "portion_description": "string",
      "estimated_calories": number
    }
  ],
  "estimated_total_calories": number,
  "confidence_note": "string"
}
Rules:
- Keep estimated_total_calories equal to the sum of item estimated_calories.
- Use standard nutrition data for portion sizes (e.g., "200 g", "1 cup (200 g)").
- Include a brief confidence_note explaining assumptions or uncertainty.
- Output valid JSON only, with no markdown fences or extra commentary."""


def _normalize_image_for_gemini(image_bytes: bytes) -> tuple[bytes, str]:
    """Decode, auto-orient, resize, and re-encode image bytes as standard RGB JPEG."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        oriented = ImageOps.exif_transpose(img)
        rgb = oriented.convert("RGB")
        rgb.thumbnail((1536, 1536))
        out = io.BytesIO()
        rgb.save(out, format="JPEG", quality=88)
        return out.getvalue(), "image/jpeg"


def analyze_meal_with_gemini(
    *,
    image_bytes: bytes | None = None,
    mime_type: str | None = None,
    description: str | None = None,
) -> FoodAnalysisPayload:
    """Call Gemini API with meal photo and/or text description and validate JSON output."""
    settings = get_settings()
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured on the server.")

    parts: list[types.Part | str] = [FOOD_ANALYSIS_PROMPT]
    if description and description.strip():
        parts.append(f"User meal description: {description.strip()}")
    if image_bytes and mime_type:
        clean_bytes, clean_mime = _normalize_image_for_gemini(image_bytes)
        parts.append(types.Part.from_bytes(data=clean_bytes, mime_type=clean_mime))

    client = genai.Client(api_key=settings.gemini_api_key)
    response = client.models.generate_content(
        model=settings.gemini_model,
        contents=parts,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            temperature=0.1,
        ),
    )

    raw_json = (response.text or "").strip()
    if not raw_json:
        raise ValueError("Gemini API returned an empty meal analysis response.")

    return FoodAnalysisPayload.model_validate_json(raw_json)
