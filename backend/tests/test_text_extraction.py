import os
import unittest
from io import BytesIO
from unittest.mock import patch, Mock

import pymupdf
from PIL import Image, ImageDraw, ImageFont

from app.services.text_extraction import extract_pages, ocr_image
from app.services.document_extraction import (
    DocumentNotFound, owned_document, transition_status, extract_owned_pages,
)


def sample_image():
    image = Image.new("RGB", (1000, 300), "white")
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 48)
    ImageDraw.Draw(image).text((30, 80), "ELIVO SAMPLE 123", font=font, fill="black")
    output = BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def sample_pdf(*types):
    with pymupdf.open() as doc:
        for kind in types:
            page = doc.new_page(width=600, height=400)
            if kind in {"digital", "mixed"}:
                page.insert_text((30, 30), "Digital page text", fontsize=18)
            if kind in {"scanned", "mixed"}:
                page.insert_image(pymupdf.Rect(0, 80, 600, 320), stream=sample_image())
        return doc.tobytes()


class ExtractPagesTests(unittest.TestCase):
    def test_digital_multipage_does_not_use_ocr(self):
        with patch("app.services.text_extraction.ocr_image") as ocr:
            pages = extract_pages(sample_pdf("digital", "digital"), "application/pdf")
        self.assertEqual([p.page_number for p in pages], [1, 2])
        self.assertEqual([p.text for p in pages], ["Digital page text"] * 2)
        ocr.assert_not_called()

    def test_mixed_pdf_keeps_every_page(self):
        with patch("app.services.text_extraction.ocr_image", side_effect=["ELIVO SAMPLE 123", "Digital page text\nELIVO SAMPLE 123", ""]):
            pages = extract_pages(sample_pdf("digital", "scanned", "mixed", "blank"), "application/pdf")
        self.assertEqual([p.method for p in pages], ["digital", "ocr", "mixed", "ocr"])
        self.assertEqual(pages[2].text, "Digital page text\nELIVO SAMPLE 123")
        self.assertEqual(pages[3].text, "")

    def test_image_and_invalid_document(self):
        with patch("app.services.text_extraction.ocr_image", return_value="ELIVO SAMPLE 123"):
            self.assertEqual(extract_pages(sample_image(), "image/png")[0].text, "ELIVO SAMPLE 123")
        with self.assertRaises(ValueError):
            extract_pages(b"", "application/pdf")
        with self.assertRaises(ValueError):
            extract_pages(b"invalid", "text/plain")

    @unittest.skipUnless(os.getenv("ELIVO_TEST_REAL_OCR") == "1", "requires PaddleOCR models")
    def test_real_ocr_on_image_scanned_and_mixed_pdf(self):
        image = extract_pages(sample_image(), "image/png")
        self.assertIn("ELIVO SAMPLE 123", image[0].text)
        pages = extract_pages(sample_pdf("digital", "scanned", "mixed"), "application/pdf")
        self.assertEqual(len(pages), 3)
        self.assertIn("Digital page text", pages[0].text)
        self.assertIn("ELIVO SAMPLE 123", pages[1].text)
        self.assertIn("ELIVO SAMPLE 123", pages[2].text)
        self.assertIn("Digital page text", pages[2].text)


class OwnerTests(unittest.TestCase):
    def setUp(self):
        self.client = Mock()
        self.doc = {"id": "document", "owner_user_id": "owner",
                    "storage_path": "owner/vault/file.pdf", "mime_type": "application/pdf",
                    "processing_status": "uploaded"}
        self.client.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value.data = [self.doc]

    def test_ownership_and_path(self):
        self.assertEqual(owned_document(self.client, "owner", "document"), self.doc)
        for path in ("other/file.pdf", "owner/../other/file.pdf", "owner//file.pdf"):
            self.doc["storage_path"] = path
            with self.assertRaises(DocumentNotFound):
                owned_document(self.client, "owner", "document")
        self.client.storage.from_.assert_not_called()

    def test_claim_and_duplicate(self):
        query = self.client.table.return_value.update.return_value
        result = query.eq.return_value.eq.return_value.eq.return_value.eq.return_value.execute.return_value
        result.data = [self.doc]
        self.assertTrue(transition_status(self.client, self.doc, "uploaded", "processing"))
        result.data = []
        self.assertFalse(transition_status(self.client, self.doc, "uploaded", "processing"))

    def test_empty_results(self):
        self.client.storage.from_.return_value.download.return_value = sample_pdf("digital")
        with patch("app.services.document_extraction.extract_pages", return_value=[]):
            with self.assertRaisesRegex(ValueError, "No readable text"):
                extract_owned_pages(self.client, self.doc)

    def test_download_and_extract(self):
        data = sample_pdf("digital")
        self.doc["file_size_bytes"] = len(data)
        self.client.storage.from_.return_value.download.return_value = data
        self.assertEqual(extract_owned_pages(self.client, self.doc)[0].text, "Digital page text")
        self.client.storage.from_.return_value.download.assert_called_once_with(self.doc["storage_path"])


if __name__ == "__main__":
    unittest.main()
