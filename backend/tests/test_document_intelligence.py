import unittest
from unittest.mock import Mock, patch
from uuid import UUID

from fastapi import HTTPException, Response

from app.core.supabase import AuthenticatedUser
from app.routers import documents
from app.services import document_intelligence as intelligence
from app.services.document_categories import PENDING_CATEGORY
from app.services.text_extraction import ExtractedPage

OWNER = "00000000-0000-4000-8000-000000000001"
DOC_ID = "00000000-0000-4000-8000-000000000002"
DOC = {"id": DOC_ID, "owner_user_id": OWNER, "storage_path": f"{OWNER}/vault/test.pdf",
       "processing_status": "completed"}
PAGES = [
    ExtractedPage(1, "INVOICE\nVendor: Example Test Company\nTotal: 42.00 USD\nInvoice Number: TEST-123", "digital"),
    ExtractedPage(2, "Due Date: 2030-02-15\nReference: EXAMPLE-01", "digital"),
]


class IntelligenceTests(unittest.TestCase):
    def test_normalized_confidence_grounded_rows(self):
        analysis = intelligence.analyze_pages(PAGES)
        rows = intelligence.field_rows(DOC, PAGES, analysis)
        values = {r["field_name"]: r for r in rows}
        self.assertEqual(values["document_classification"]["field_value"], "invoice")
        self.assertEqual(values["total_amount"]["field_value"], "42.00 USD")
        self.assertEqual(values["total_amount"]["normalized_value"], "42")
        self.assertEqual(values["due_date"]["page_number"], 2)
        self.assertTrue(all(r["review_status"] == "pending" and 0 <= r["confidence_score"] <= 1 for r in rows))
        self.assertEqual(rows, intelligence.field_rows(DOC, PAGES, analysis))
        self.assertTrue(all(r["owner_user_id"] == OWNER and r["document_id"] == DOC_ID for r in rows))

    def test_qualified_observations_conflicts_and_ambiguous_values(self):
        pages = [ExtractedPage(1, "MARK SHEET\nStudent Name: First Student\nDOB: 01/02/2000\nIssue Date: 11/18/2026\nSubject | Score | Grade\nMath | 90 | A\nHistory | 85 | B", "digital"),
                 ExtractedPage(2, "Student Name: Other Student", "digital")]
        rows = intelligence.field_rows(DOC, pages, intelligence.analyze_pages(pages))
        values = {r["field_name"]: r for r in rows}
        self.assertNotIn("full_name", values)
        self.assertEqual(values["subject_marks:math"]["normalized_value"], "90")
        self.assertEqual(values["subject_marks:history"]["normalized_value"], "85")
        self.assertEqual(values["date_of_birth"]["normalized_value"], "2000-02-01")
        self.assertEqual(values["date_of_birth"]["field_value"], "01/02/2000")
        self.assertIsNone(values["issue_date"]["normalized_value"])
        self.assertEqual(values["issue_date"]["field_value"], "11/18/2026")

    def test_subtype_rows_keep_parent_and_specific_identifier(self):
        pages = [ExtractedPage(1, "DRIVING LICENCE\nLicence Number: DL-001\nDocument ID: DL-001\nName: Fictional Person", "digital")]
        result = intelligence.analyze_pages(pages)
        rows = intelligence.field_rows(DOC, pages, result)
        values = {r["field_name"]: r for r in rows}
        self.assertEqual(values["document_classification"]["normalized_value"], "driving_licence")
        self.assertEqual(values["document_parent_classification"]["normalized_value"], "identity_document")
        self.assertEqual(values["document_subtype"]["normalized_value"], "driving_licence")
        self.assertEqual(values["driving_licence_number"]["normalized_value"], "DL-001")
        self.assertNotIn("document_number", values)
        self.assertEqual(len(rows), len(values))
        self.assertEqual(values["document_subtype"]["page_number"], 1)
        self.assertGreater(values["document_subtype"]["confidence_score"], 0)

    def test_verified_and_dismissed_insert_only(self):
        existing = [{"field_name": "Vendor", "field_value": "reviewed", "review_status": "verified"},
                    {"field_name": "due_date", "field_value": "rejected", "review_status": "dismissed"}]
        client = Mock()
        rows = intelligence.field_rows(DOC, PAGES, intelligence.analyze_pages(PAGES))
        with patch.object(intelligence, "list_fields", side_effect=[existing, existing]):
            intelligence.save_fields(client, DOC, rows)
        args = client.table.return_value.upsert.call_args_list[0]
        self.assertEqual(args.kwargs, {"on_conflict": "id", "ignore_duplicates": True})
        self.assertTrue({"vendor", "due_date"}.isdisjoint(r["field_name"] for r in args.args[0]))


class AnalysisRouteTests(unittest.TestCase):
    def setUp(self):
        self.doc = dict(DOC)
        self.user = AuthenticatedUser(id=OWNER, access_token="synthetic")
        for module, name, result in [
            (documents, "get_user_client", Mock()), (documents, "get_service_client", Mock()),
            (documents, "owned_document", self.doc), (documents, "load_analysis_source", (PAGES, None)),
            (documents, "transition_status", True), (documents, "save_analysis_failure", None),
            (intelligence, "list_fields", []), (intelligence, "save_fields", [{"field_name": "document_classification"}]),
        ]:
            patcher = patch.object(module, name, return_value=result)
            setattr(self, name, patcher.start())
            self.addCleanup(patcher.stop)

    def marker(self):
        return {"field_name": intelligence.VERSION_FIELD, "field_value": intelligence.ENGINE_VERSION}

    def call(self, reprocess=False):
        response = Response()
        try:
            body = documents.analyze_document(UUID(DOC_ID), response, self.user, reprocess=reprocess)
            self.assertEqual(response.headers["Cache-Control"], "no-store")
            return response.status_code, body
        except HTTPException as exc:
            return exc.status_code, exc.detail

    def test_success_and_duplicate_no_external_ai(self):
        with patch("google.genai.Client", side_effect=AssertionError("No external AI")) as gemini:
            self.assertEqual(self.call()[0], 200)
            rows = self.save_fields.call_args.args[2]
            self.assertEqual(rows[0]["field_value"], "invoice")
            gemini.assert_not_called()
        self.assertEqual(self.transition_status.call_args.args[-2:], ("processing", "completed"))
        self.list_fields.return_value = [{"field_name": "document_classification"}, self.marker()]
        self.assertEqual(self.call()[0], 200)
        self.save_fields.assert_called_once()

    def test_existing_unversioned_classification_is_reanalyzed(self):
        existing = [
            {"field_name": "document_classification", "field_value": "identity_document", "review_status": "pending"},
            {"field_name": "document_number", "field_value": "OLD-001", "normalized_value": "CORRECTED-001", "review_status": "verified"},
        ]
        self.list_fields.return_value = existing
        status, body = self.call()
        self.assertEqual(status, 200)
        self.save_fields.assert_called_once()
        self.load_analysis_source.assert_called_once()
        self.assertEqual(self.transition_status.call_args.args[-2:], ("processing", "completed"))

    def test_versioned_existing_classification_is_cached(self):
        existing = [{"field_name": "document_classification", "field_value": "identity_document"}, self.marker()]
        self.list_fields.return_value = existing
        status, body = self.call()
        self.assertEqual(status, 200)
        self.assertEqual(body["fields"], existing[:1])
        self.save_fields.assert_not_called()
        self.load_analysis_source.assert_not_called()
        self.transition_status.assert_not_called()

    def test_cached_supported_document_returns_identifier_free_filename_suggestion(self):
        self.list_fields.return_value = [
            {"field_name": intelligence.CLASSIFICATION_FIELD, "field_value": "vehicle_registration_certificate"},
            self.marker(),
            {"field_name": "registration_date", "field_value": "01/02/2020", "normalized_value": "2020-02-01"},
            {"field_name": "vehicle_registration_number", "field_value": "KL07AB1234"},
        ]
        status, body = self.call()
        self.assertEqual(status, 200)
        self.assertEqual(body["suggested_filename"], "vehicle-registration-2020.pdf")
        self.assertNotIn("KL07AB1234", body["suggested_filename"])

    def test_older_provider_analysis_version_is_reprocessed(self):
        self.list_fields.return_value = [
            {"field_name": "document_classification", "field_value": "bus_ticket", "review_status": "pending"},
            {"field_name": intelligence.VERSION_FIELD, "field_value": "1.7", "normalized_value": "1.7", "review_status": "pending"},
        ]
        status, _ = self.call()
        self.assertEqual(status, 200)
        self.load_analysis_source.assert_called_once()
        self.save_fields.assert_called_once()

    def test_failure_and_retry_preserve_text(self):
        self.save_fields.side_effect = OSError("simulated database failure")
        self.assertEqual(self.call()[0], 503)
        self.save_analysis_failure.assert_called_once()
        self.assertEqual(self.save_analysis_failure.call_args.args[-1], "local_analysis_failed")
        self.assertEqual(self.transition_status.call_args.args[-2:], ("processing", "completed"))
        self.save_fields.side_effect = None
        self.assertEqual(self.call()[0], 200)
        self.assertEqual(self.load_analysis_source.call_count, 2)

    def test_groq_error_uses_safe_retryable_analysis_response(self):
        from app.services.groq_extraction import GroqAPIError
        with patch("app.services.document_intelligence.analyze_pages_with_fallback",
                   side_effect=GroqAPIError("Groq rate limit exceeded. Retry later.")):
            status, message = self.call()
        self.assertEqual(status, 503)
        self.assertEqual(message, "Groq rate limit exceeded. Retry later.")
        self.save_analysis_failure.assert_called_once()
        self.assertEqual(self.save_analysis_failure.call_args.args[-1], "external_analysis_failed")

    def test_explicit_reprocessing_respects_disabled_groq_switch(self):
        from app.services.groq_extraction import extract_document_fields_with_groq
        unknown_pages = [ExtractedPage(1, "UNFAMILIAR PASS\nName: Fictional Person", "digital")]
        disabled = type("Settings", (), {"groq_extraction_enabled": False})()
        with patch.object(documents, "extract_owned_pages", return_value=unknown_pages), \
                patch.object(documents, "save_extracted_pages"), \
                patch.object(documents, "assign_pending_category"), \
                patch("app.services.document_intelligence.get_settings", return_value=disabled), \
                patch("app.services.groq_extraction.extract_document_fields_with_groq", wraps=extract_document_fields_with_groq) as groq_call:
            status, _ = self.call(reprocess=True)
        self.assertEqual(status, 200)
        groq_call.assert_not_called()

    def test_category_is_assigned_after_fields_and_failed_write_retries_saved_classification(self):
        self.doc["document_type"] = PENDING_CATEGORY
        saved = [*intelligence.field_rows(self.doc, PAGES, intelligence.analyze_pages(PAGES)), self.marker()]
        self.save_fields.return_value = saved
        with patch.object(documents, "assign_pending_category", side_effect=OSError("category write failed")) as assign:
            self.assertEqual(self.call()[0], 503)
            assign.assert_called_once_with(self.get_service_client.return_value, self.doc, saved)
            self.save_fields.assert_called_once()
            self.assertEqual(self.transition_status.call_args.args[-2:], ("processing", "completed"))
        self.list_fields.return_value = saved
        self.load_analysis_source.reset_mock()
        self.save_fields.reset_mock()
        with patch.object(documents, "assign_pending_category") as assign, patch.object(intelligence, "analyze_pages") as classify:
            self.assertEqual(self.call()[0], 200)
            assign.assert_called_once_with(self.get_service_client.return_value, self.doc, saved)
            classify.assert_not_called()
            self.load_analysis_source.assert_not_called()
            self.save_fields.assert_not_called()

    def test_missing_text_and_input_limit(self):
        self.doc["processing_status"] = "uploaded"
        self.assertEqual(self.call()[0], 409)
        self.doc["processing_status"] = "completed"
        self.load_analysis_source.return_value = (None, None)
        self.assertEqual(self.call()[0], 409)
        self.load_analysis_source.return_value = ([ExtractedPage(1, "x" * 1_000_001, "digital")], None)
        self.assertEqual(self.call()[0], 413)
        self.transition_status.assert_not_called()

    def test_duplicate_claim_and_ownership(self):
        self.transition_status.return_value = False
        response = Response()
        documents.analyze_document(UUID(DOC_ID), response, self.user)
        self.assertEqual(response.status_code, 202)
        self.save_fields.assert_not_called()
        from app.services.document_extraction import DocumentNotFound
        self.owned_document.side_effect = DocumentNotFound()
        self.assertEqual(self.call()[0], 404)
