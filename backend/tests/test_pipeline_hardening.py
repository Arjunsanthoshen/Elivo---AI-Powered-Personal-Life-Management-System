import json
import unittest
from fastapi import BackgroundTasks, HTTPException
from unittest.mock import Mock, patch

from app.core.config import Settings
from app.core.supabase import AuthenticatedUser
from app.routers import health as health_routes
from app.services import food_analysis
from app.services import document_extraction as extraction, health_gemini_privacy as intelligence, health_extraction as health
from app.services.text_extraction import ExtractedPage
from test_document_intelligence import PAGES, DOC


class PrivacyAndLimitsTests(unittest.TestCase):
    def test_legacy_health_unapproved_data_never_contacts_gemini(self):
        pages = [ExtractedPage(1, "Fictional health fixture", "digital")]
        config = Settings(_env_file=None, gemini_api_key="synthetic", health_gemini_mode="disabled")
        with patch.object(intelligence, "get_settings", return_value=config), patch.object(health.genai, "Client") as client:
            with self.assertRaises(intelligence.AnalysisUnavailable):
                health.parse_measurements_with_gemini(pages)
            config.health_gemini_mode = "synthetic"
            config.health_gemini_synthetic_sha256 = intelligence.synthetic_digest(PAGES)
            with self.assertRaises(intelligence.AnalysisUnavailable):
                health.parse_measurements_with_gemini(pages)
            client.assert_not_called()

    def test_legacy_health_approved_fixture_retains_parser(self):
        pages = [ExtractedPage(1, "Fictional measurement: 42 units", "digital")]
        config = Settings(_env_file=None, gemini_api_key="synthetic", health_gemini_mode="synthetic",
                          health_gemini_synthetic_sha256=intelligence.synthetic_digest(pages))
        with patch.object(intelligence, "get_settings", return_value=config), patch.object(health, "get_settings", return_value=config), patch.object(health.genai, "Client") as client:
            response = client.return_value.models.generate_content.return_value
            response.text = '{"measurements":[{"measurement_name":"Fictional measurement","numeric_value":42,"text_value":null,"unit":"units","measured_on":null}]}'
            result = health.parse_measurements_with_gemini(pages)
            self.assertEqual(result.measurements[0].numeric_value, 42)
            client.assert_called_once()

    def test_large_input_never_contacts_gemini_even_when_approved(self):
        pages = [ExtractedPage(1, "fictional " * 20_000, "digital")]
        config = Settings(_env_file=None, gemini_api_key="synthetic", health_gemini_mode="synthetic",
                          health_gemini_synthetic_sha256=intelligence.synthetic_digest(pages))
        with patch.object(intelligence, "get_settings", return_value=config), patch.object(health.genai, "Client") as client:
            self.assertFalse(intelligence.analysis_input_fits(pages))
            with self.assertRaises(intelligence.AnalysisUnavailable):
                health.parse_measurements_with_gemini(pages)
            client.assert_not_called()

    def test_health_gate_compatibility_and_food_configuration(self):
        config = Settings(_env_file=None, DOCUMENT_GEMINI_MODE="synthetic", DOCUMENT_GEMINI_SYNTHETIC_SHA256="fixture", gemini_api_key="test")
        self.assertEqual(config.health_gemini_mode, "synthetic")
        self.assertEqual(config.health_gemini_synthetic_sha256, "fixture")
        config = Settings(_env_file=None, HEALTH_GEMINI_MODE="disabled", DOCUMENT_GEMINI_MODE="paid", gemini_api_key="test")
        self.assertEqual(config.health_gemini_mode, "disabled")
        with patch.object(food_analysis, "get_settings", return_value=config), patch.object(food_analysis.genai, "Client") as client:
            client.return_value.models.generate_content.return_value.text = '{"items":[],"estimated_total_calories":0,"confidence_note":"Synthetic test"}'
            self.assertEqual(food_analysis.analyze_meal_with_gemini(description="Fictional meal").estimated_total_calories, 0)
            client.assert_called_once_with(api_key="test")

    def test_vault_health_document_cannot_enter_legacy_gemini_workflow(self):
        document = {**DOC, "storage_path": f'{DOC["owner_user_id"]}/health/{DOC["id"]}.pdf',
                    "document_type": "Health", "mime_type": "application/pdf", "processing_status": "failed"}
        with patch.object(health, "get_service_client"), patch.object(health, "owned_document", return_value=document),                 patch.object(health, "transition_status") as transition, patch.object(health.genai, "Client") as client:
            health.run_health_extraction(document["id"], document["owner_user_id"], document["storage_path"], document["mime_type"])
            transition.assert_not_called()
            client.assert_not_called()
        user = AuthenticatedUser(id=document["owner_user_id"], access_token="test")
        tasks = BackgroundTasks()
        with patch.object(health_routes, "get_user_client"), patch.object(health_routes, "_get_owned_document", return_value=document):
            with self.assertRaises(HTTPException) as exc:
                health_routes.retry_health_extraction(document["id"], tasks, user)
        self.assertEqual(exc.exception.status_code, 409)
        self.assertFalse(tasks.tasks)

    def test_corrupt_artifact_is_recoverable_but_not_used(self):
        document = {**DOC, "mime_type": "application/pdf", "file_size_bytes": 100}
        client = Mock()
        storage = client.storage.from_.return_value
        extraction.save_extracted_pages(client, document, PAGES)
        valid = storage.upload.call_args.args[1]
        storage.download.return_value = valid
        self.assertEqual(extraction.load_extracted_pages(client, document), PAGES)
        for content in (b"invalid-json", b"null", b"[]"):
            storage.download.return_value = content
            self.assertIsNone(extraction.load_extraction_artifact(client, document))
        payload = json.loads(valid)
        payload["pages"][1]["page_number"] = 1
        storage.download.return_value = json.dumps(payload).encode()
        self.assertIsNone(extraction.load_extraction_artifact(client, document))
        payload["pages"][1]["page_number"] = 2
        payload["pages"][1]["method"] = []
        storage.download.return_value = json.dumps(payload).encode()
        self.assertIsNone(extraction.load_extraction_artifact(client, document))
