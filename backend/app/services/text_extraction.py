"""Reusable, local page-level text extraction (no AI processing)."""
from dataclasses import dataclass
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
import re

import pymupdf
from PIL import Image, ImageOps

MAX_PAGES = 200
MAX_IMAGE_PIXELS = 40_000_000
MAX_RENDER_SIDE = 4096
_ocr_lock = Lock()
_pdf_lock = Lock()


@dataclass(frozen=True)
class ExtractedPage:
    page_number: int
    text: str
    method: str


@lru_cache(maxsize=1)
def _get_ocr():
    # PaddleOCR 3.x uses predict() and mapping-style results. Lazy initialization
    # keeps the model out of API startup and purely digital PDF processing.
    from paddleocr import PaddleOCR

    # Paddle 3.3.1 CPU oneDNN fails on PP-OCRv6 PIR array attributes.
    return PaddleOCR(
        lang="en", device="cpu", enable_mkldnn=False, use_doc_orientation_classify=False,
        use_doc_unwarping=False, use_textline_orientation=False,
    )


def ocr_image(image: Image.Image) -> str:
    if image.width * image.height > MAX_IMAGE_PIXELS:
        raise ValueError("Image dimensions exceed the extraction limit.")
    rgb = ImageOps.exif_transpose(image).convert("RGB")
    rgb.thumbnail((MAX_RENDER_SIDE, MAX_RENDER_SIDE))
    with TemporaryDirectory(prefix="elivo-ocr-") as directory:
        path = Path(directory) / "page.png"
        rgb.save(path)
        # Paddle predictors share mutable inference state; serialize calls.
        with _ocr_lock:
            results = _get_ocr().predict(str(path))
    lines = []
    for result in results:
        if "rec_texts" not in result:
            raise ValueError("Unexpected PaddleOCR result format.")
        lines.extend(str(text).strip() for text in result["rec_texts"] if str(text).strip())
    return "\n".join(lines)


def _has_substantial_image(page) -> bool:
    area = page.rect.get_area()
    return bool(area and any(
        (pymupdf.Rect(info["bbox"]) & page.rect).get_area() >= area * 0.15
        for info in page.get_image_info()
    ))


def _merge_text(digital: str, recognized: str) -> str:
    def normalize(value: str) -> str:
        return re.sub(r"\W+", "", value.casefold())

    seen = {normalize(line) for line in digital.splitlines() if line.strip()}
    extra = []
    for line in recognized.splitlines():
        key = normalize(line)
        if key and key not in seen:
            seen.add(key)
            extra.append(line)
    return "\n".join([digital, *extra]).strip()


def extract_pages(file_bytes: bytes, mime_type: str) -> list[ExtractedPage]:
    """Preserve 1-based page boundaries, including blank pages."""
    if not file_bytes:
        raise ValueError("Document is empty.")
    if mime_type == "application/pdf":
        # PyMuPDF does not support concurrent threads.
        with _pdf_lock, pymupdf.open(stream=file_bytes, filetype="pdf") as document:
            if document.needs_pass:
                raise ValueError("Password-protected PDFs are unsupported.")
            if not 0 < len(document) <= MAX_PAGES:
                raise ValueError("PDF page count exceeds the extraction limit or is empty.")
            pages = []
            for index, page in enumerate(document, 1):
                digital = page.get_text("text", sort=True).strip()
                if digital and not _has_substantial_image(page):
                    pages.append(ExtractedPage(index, digital, "digital"))
                    continue
                scale = min(200 / 72, MAX_RENDER_SIDE / max(page.rect.width, page.rect.height))
                pixmap = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False, colorspace=pymupdf.csRGB)
                with Image.open(BytesIO(pixmap.tobytes("png"))) as image:
                    recognized = ocr_image(image)
                pages.append(ExtractedPage(index, _merge_text(digital, recognized) if digital else recognized, "mixed" if digital else "ocr"))
            return pages
    if mime_type not in {"image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif"}:
        raise ValueError("Unsupported document type.")
    with Image.open(BytesIO(file_bytes)) as image:
        return [ExtractedPage(1, ocr_image(image), "ocr")]
