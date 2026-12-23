import unittest
from unittest.mock import Mock, patch
from uuid import UUID

from fastapi import Response
from app.core.supabase import AuthenticatedUser
from app.routers import documents
from app.services.document_categories import PENDING_CATEGORY
from app.services.document_intelligence import CLASSIFICATION_FIELD, VERSION_FIELD, ENGINE_VERSION

OWNER = "00000000-0000-4000-8000-000000000001"
DOC_ID = "00000000-0000-4000-8000-000000000002"


class StatusTests(unittest.TestCase):
    def setUp(self):
        self.doc = {"id": DOC_ID, "owner_user_id": OWNER, "storage_path": f"{OWNER}/vault/{DOC_ID}.pdf",
                    "document_type": "Personal", "processing_status": "uploaded"}
        self.client = Mock()
        self.classification = self.client.table.return_value.select.return_value.eq.return_value.eq.return_value.in_.return_value.limit.return_value.execute.return_value
        self.classification.data = []
        self.pending = self.client.table.return_value.select.return_value.eq.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value
        self.pending.data = []
        self.artifact = {"pages": [{"page_number": 1, "text": "synthetic text", "method": "digital"}]}
        self.user = AuthenticatedUser(id=OWNER, access_token="synthetic")
        for module, name, result in [
            (documents, "get_user_client", self.client),
            (documents, "owned_document", self.doc),
            (documents, "get_service_client", Mock()),
            (documents, "load_extraction_artifact", self.artifact),
        ]:
            patcher = patch.object(module, name, return_value=result)
            setattr(self, name, patcher.start())
            self.addCleanup(patcher.stop)

    def stage(self):
        response = Response()
        result = documents.document_processing(UUID(DOC_ID), response, self.user)
        self.assertNotIn("pages", result)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        return result["stage"]

    def test_actual_stages(self):
        self.assertEqual(self.stage(), "uploaded")
        self.doc["processing_status"] = "failed"
        self.assertEqual(self.stage(), "extraction_failed")
        self.doc["processing_status"] = "processing"
        self.load_extraction_artifact.return_value = None
        self.assertEqual(self.stage(), "extracting")
        self.load_extraction_artifact.return_value = self.artifact
        self.assertEqual(self.stage(), "analyzing")
        self.doc["processing_status"] = "completed"
        self.assertEqual(self.stage(), "text_ready")
        self.artifact["analysis_failure"] = "rate_limit"
        self.assertEqual(self.stage(), "analysis_failed")
        self.artifact["pages"][0]["text"] = "x" * 1_000_001
        self.assertEqual(self.stage(), "analysis_blocked")
        self.classification.data = [{"field_name": CLASSIFICATION_FIELD}, {"field_name": VERSION_FIELD, "field_value": ENGINE_VERSION}]
        self.load_extraction_artifact.reset_mock()
        self.assertEqual(self.stage(), "completed")
        self.load_extraction_artifact.assert_not_called()

    def test_stale_classification_is_not_completed(self):
        self.doc["processing_status"] = "completed"
        self.classification.data = [{"field_name": CLASSIFICATION_FIELD, "field_value": "identity_document"}]
        self.assertEqual(self.stage(), "text_ready")
        self.load_extraction_artifact.return_value = None
        self.assertEqual(self.stage(), "uploaded")

    def test_saved_classification_with_pending_category_remains_retryable(self):
        self.doc["processing_status"] = "completed"
        self.doc["document_type"] = PENDING_CATEGORY
        self.classification.data = [{"field_name": CLASSIFICATION_FIELD}, {"field_name": VERSION_FIELD, "field_value": ENGINE_VERSION}]
        self.assertEqual(self.stage(), "text_ready")
        self.load_extraction_artifact.assert_not_called()
        self.doc["document_type"] = "Uncategorised"
        response = documents.document_processing(UUID(DOC_ID), Response(), self.user)
        self.assertEqual(response["stage"], "completed")
        self.assertEqual(response["document_type"], "Uncategorised")

    def test_vault_health_and_legacy_are_distinct(self):
        self.doc["storage_path"] = f"{OWNER}/health/{DOC_ID}.pdf"
        self.doc["document_type"] = "Health"
        self.assertEqual(self.stage(), "uploaded")
        self.doc["storage_path"] = f"{OWNER}/health/legacy-report.pdf"
        self.assertEqual(self.stage(), "health_workflow")


    def test_expiry_is_available_even_if_profile_reconciliation_fails(self):
        self.doc["processing_status"] = "completed"
        self.classification.data = [
            {"field_name": CLASSIFICATION_FIELD, "field_value": "driving_licence"},
            {"field_name": VERSION_FIELD, "field_value": ENGINE_VERSION},
            {"field_name": "expiry_date", "field_value": "01/01/2020",
             "normalized_value": "2020-01-01", "review_status": "pending"},
        ]
        result = documents.document_processing(UUID(DOC_ID), Response(), self.user)
        self.assertEqual(result["stage"], "completed")
        self.assertEqual(result["expiry_date"], "2020-01-01")
