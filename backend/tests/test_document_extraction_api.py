import unittest
from unittest.mock import Mock, patch
from uuid import UUID

from fastapi import HTTPException, Response

from app.core.supabase import AuthenticatedUser, get_current_user
from app.main import app
from app.routers import documents
from app.services.document_extraction import DocumentNotFound, load_extracted_pages, save_extracted_pages
from app.services.text_extraction import ExtractedPage

OWNER = "00000000-0000-4000-8000-000000000001"
DOC_ID = "00000000-0000-4000-8000-000000000002"


class DocumentApiTests(unittest.TestCase):
    def setUp(self):
        self.doc = {"id": DOC_ID, "owner_user_id": OWNER, "storage_path": f"{OWNER}/vault/sample.pdf",
                    "document_type": "Personal", "mime_type": "application/pdf",
                    "file_size_bytes": 100, "processing_status": "uploaded"}
        self.pages = [ExtractedPage(1, "sample", "digital"), ExtractedPage(2, "", "ocr")]
        app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(id=OWNER, access_token="test")
        self.addCleanup(app.dependency_overrides.clear)
        self.user = AuthenticatedUser(id=OWNER, access_token="test")
        for name, value in [
            ("get_user_client", Mock()), ("get_service_client", Mock()),
            ("owned_document", self.doc), ("transition_status", True),
            ("extract_owned_pages", self.pages), ("save_extracted_pages", None),
            ("load_extracted_pages", None),
        ]:
            patcher = patch.object(documents, name, return_value=value)
            setattr(self, name, patcher.start())
            self.addCleanup(patcher.stop)

    def post(self):
        response = Response()
        try:
            body = documents.extract_document(UUID(DOC_ID), response, self.user)
            return response.status_code, body
        except HTTPException as exc:
            return exc.status_code, {"detail": exc.detail}

    def test_success_and_duplicate(self):
        self.assertIn("/api/documents/{document_id}/extract", app.openapi()["paths"])
        status, body = self.post()
        self.assertEqual(status, 200)
        self.assertEqual(body["pages"][1]["page_number"], 2)
        self.save_extracted_pages.assert_called_once()
        self.doc["processing_status"] = "processing"
        self.assertEqual(self.post()[0], 202)
        self.extract_owned_pages.assert_called_once()
        self.doc["processing_status"] = "completed"
        self.load_extracted_pages.return_value = self.pages
        self.assertEqual(self.post()[1]["pages"][0]["text"], "sample")
        self.extract_owned_pages.assert_called_once()
        result = documents.get_document_text(UUID(DOC_ID), Response(), self.user)
        self.assertEqual(result["pages"][0]["text"], "sample")

    def test_missing_and_failed(self):
        self.owned_document.side_effect = DocumentNotFound()
        self.assertEqual(self.post()[0], 404)
        self.get_service_client.assert_not_called()
        self.owned_document.side_effect = None
        self.extract_owned_pages.side_effect = ValueError("empty")
        self.assertEqual(self.post()[0], 422)
        self.assertEqual(self.transition_status.call_args.args[-2:], ("processing", "failed"))
        self.save_extracted_pages.assert_not_called()

    def test_competing_claim_and_health_status(self):
        self.transition_status.return_value = False
        self.assertEqual(self.post()[0], 202)
        self.extract_owned_pages.assert_not_called()
        self.doc["storage_path"] = f"{OWNER}/health/sample.pdf"
        self.assertEqual(self.post()[0], 409)

    def test_artifact_round_trip(self):
        client = Mock()
        bucket = client.storage.from_.return_value
        save_extracted_pages(client, self.doc, self.pages)
        path, data = bucket.upload.call_args.args
        self.assertEqual(path, f"{OWNER}/.elivo-extraction/{DOC_ID}.json")
        bucket.download.return_value = data
        self.assertEqual(load_extracted_pages(client, self.doc), self.pages)
        self.doc["storage_path"] = f"{OWNER}/vault/different.pdf"
        self.assertIsNone(load_extracted_pages(client, self.doc))
