import json
import unittest
from unittest.mock import MagicMock, Mock, patch
from uuid import UUID

from fastapi import HTTPException, Response
from google.genai.errors import APIError
from pydantic import ValidationError

from app.core.config import Settings
from app.core.supabase import AuthenticatedUser
from app.routers import documents
from app.services import document_intelligence as intelligence
from app.services.text_extraction import ExtractedPage

OWNER = "00000000-0000-4000-8000-000000000001"
DOC_ID = "00000000-0000-4000-8000-000000000002"
DOC = {"id": DOC_ID, "owner_user_id": OWNER, "storage_path": f"{OWNER}/vault/test.pdf",
       "processing_status": "completed"}
PAGES = [
    ExtractedPage(1, "SYNTHETIC INVOICE\nVendor: Example Test Company\nTotal: 42.00 USD\nInvoice Number: TEST-123", "digital"),
    ExtractedPage(2, "Due Date: 2030-02-15\nReference: EXAMPLE-01", "digital"),
]


def proposed(name, value, evidence, page=1):
    return {"field_name": name, "field_value": value, "evidence": evidence, "page_number": page}


def analysis(fields=None):
    return intelligence.DocumentAnalysis.model_validate({
        "classification": "invoice",
        "classification_source": {"page_number": 1, "evidence": "SYNTHETIC INVOICE"},
        "fields": fields if fields is not None else [
            proposed("vendor", "Example Test Company", "Vendor: Example Test Company"),
            proposed("due_date", "2030-02-15", "Due Date: 2030-02-15", 2),
        ],
    })


class IntelligenceTests(unittest.TestCase):
    def test_schema_and_grounding(self):
        payload = analysis([
            proposed("vendor", "Example Test Company", "Vendor: Example Test Company"),
            proposed("vendor", "Example Test Company", "Vendor: Example Test Company"),
            proposed("due_date", "2030-02-15", "Due Date: 2030-02-15", 2),
            proposed("city", "Imaginary city", "Vendor: Example Test Company"),
            proposed("invoice_number", "TEST-123", "Invoice Number: TEST-123", 2),
            proposed("total_amount", "42", "Total: 42.00 USD"),
        ])
        rows = intelligence.field_rows(DOC, PAGES, payload)
        self.assertEqual([r["field_name"] for r in rows], ["document_classification", "vendor", "due_date"])
        self.assertEqual(rows[2]["page_number"], 2)
        self.assertTrue(all(r["review_status"] == "pending" for r in rows))
        self.assertEqual(rows, intelligence.field_rows(DOC, PAGES, payload))
        self.assertNotIn("normalized_value", rows[1])

    def test_conflicting_fields_and_bad_classification(self):
        payload = analysis([
            proposed("reference_number", "TEST-123", "Invoice Number: TEST-123"),
            proposed("reference_number", "EXAMPLE-01", "Reference: EXAMPLE-01", 2),
        ])
        self.assertEqual(len(intelligence.field_rows(DOC, PAGES, payload)), 1)
        payload.classification_source.page_number = 2
        with self.assertRaises(intelligence.InvalidAnalysis):
            intelligence.field_rows(DOC, PAGES, payload)

    def test_invalid_schema(self):
        data = analysis().model_dump()
        data["fields"][0]["page_number"] = "1"
        with self.assertRaises(ValidationError):
            intelligence.DocumentAnalysis.model_validate(data)
        data["fields"][0]["page_number"] = 1
        data["fields"][0]["field_name"] = "invented_field"
        with self.assertRaises(ValidationError):
            intelligence.DocumentAnalysis.model_validate(data)

    def test_privacy_gate_and_sdk_retry_options(self):
        config = Settings(_env_file=None, gemini_api_key="test-key", document_gemini_mode="synthetic",
                          document_gemini_synthetic_sha256=intelligence.synthetic_digest(PAGES))
        with patch.object(intelligence, "get_settings", return_value=config), patch.object(intelligence.genai, "Client") as constructor:
            sdk = constructor.return_value.__enter__.return_value
            sdk.models.generate_content.return_value.text = analysis().model_dump_json()
            self.assertEqual(intelligence.analyze_pages(PAGES), analysis())
            options = constructor.call_args.kwargs["http_options"]
            self.assertEqual(options.retry_options.attempts, 3)
            self.assertIn(429, options.retry_options.http_status_codes)
            self.assertEqual(json.loads(sdk.models.generate_content.call_args.kwargs["contents"])[0]["text"], PAGES[0].text)
            with self.assertRaises(intelligence.AnalysisUnavailable):
                intelligence.analyze_pages([ExtractedPage(1, "different input", "digital")])
            constructor.assert_called_once()
            config.document_gemini_mode = "disabled"
            with self.assertRaises(intelligence.AnalysisUnavailable):
                intelligence.analyze_pages(PAGES)

    def test_invalid_response_and_verified_insert_only(self):
        config = Settings(_env_file=None, gemini_api_key="test", document_gemini_mode="synthetic",
                          document_gemini_synthetic_sha256=intelligence.synthetic_digest(PAGES))
        with patch.object(intelligence, "get_settings", return_value=config), patch.object(intelligence.genai, "Client") as client:
            client.return_value.__enter__.return_value.models.generate_content.return_value.text = '{"fields":[]}'
            with self.assertRaises(intelligence.InvalidAnalysis):
                intelligence.analyze_pages(PAGES)
        verified = {"field_name": "Vendor", "field_value": "reviewed", "review_status": "verified"}
        client = Mock()
        with patch.object(intelligence, "list_fields", side_effect=[[verified], [verified]]):
            intelligence.save_fields(client, DOC, intelligence.field_rows(DOC, PAGES, analysis()))
        args = client.table.return_value.upsert.call_args
        self.assertEqual(args.kwargs, {"on_conflict": "id", "ignore_duplicates": True})
        self.assertNotIn("vendor", [r["field_name"] for r in args.args[0]])


class AnalysisRouteTests(unittest.TestCase):
    def setUp(self):
        self.doc = dict(DOC)
        self.user = AuthenticatedUser(id=OWNER, access_token="synthetic")
        for module, name, result in [
            (documents, "get_user_client", Mock()), (documents, "get_service_client", Mock()),
            (documents, "owned_document", self.doc), (documents, "load_extracted_pages", PAGES),
            (documents, "transition_status", True), (documents, "save_analysis_failure", None),
            (intelligence, "list_fields", []), (intelligence, "check_gemini_eligibility", None),
            (intelligence, "analyze_pages", analysis()), (intelligence, "save_fields", [{"field_name": "document_classification"}]),
        ]:
            patcher = patch.object(module, name, return_value=result)
            setattr(self, name, patcher.start())
            self.addCleanup(patcher.stop)

    def call(self):
        response = Response()
        try:
            body = documents.analyze_document(UUID(DOC_ID), response, self.user)
            return response.status_code, body
        except HTTPException as exc:
            return exc.status_code, exc.detail

    def test_success_and_duplicate(self):
        self.assertEqual(self.call()[0], 200)
        self.assertEqual(self.transition_status.call_args.args[-2:], ("processing", "completed"))
        self.list_fields.return_value = [{"field_name": "document_classification"}]
        self.assertEqual(self.call()[0], 200)
        self.analyze_pages.assert_called_once()

    def test_rate_limit_restores_status(self):
        self.analyze_pages.side_effect = APIError(429, {"error": {"message": "rate limited"}})
        self.assertEqual(self.call()[0], 429)
        self.save_fields.assert_not_called()
        self.save_analysis_failure.assert_called_once()
        self.assertEqual(self.save_analysis_failure.call_args.args[-1], "rate_limit")
        self.assertEqual(self.transition_status.call_args.args[-2:], ("processing", "completed"))

    def test_privacy_and_failures(self):
        self.doc["processing_status"] = "uploaded"
        self.assertEqual(self.call()[0], 409)
        self.doc["processing_status"] = "completed"
        self.check_gemini_eligibility.side_effect = intelligence.AnalysisUnavailable("disabled")
        self.assertEqual(self.call()[0], 503)
        self.transition_status.assert_not_called()
        self.check_gemini_eligibility.side_effect = None
        self.analyze_pages.side_effect = intelligence.InvalidAnalysis("invalid")
        self.assertEqual(self.call()[0], 502)
        self.save_fields.assert_not_called()

    def test_duplicate_claim_and_ownership(self):
        self.transition_status.return_value = False
        response = Response()
        documents.analyze_document(UUID(DOC_ID), response, self.user)
        self.assertEqual(response.status_code, 202)
        self.analyze_pages.assert_not_called()
        from app.services.document_extraction import DocumentNotFound
        self.owned_document.side_effect = DocumentNotFound()
        self.assertEqual(self.call()[0], 404)
