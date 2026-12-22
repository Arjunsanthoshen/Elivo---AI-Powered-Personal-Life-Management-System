import json
import unittest
from unittest.mock import Mock, patch

from app.core.config import Settings
from app.services import document_extraction as extraction, document_intelligence as intelligence, health_extraction as health
from app.services.text_extraction import ExtractedPage
from test_document_intelligence import PAGES, DOC


class PrivacyAndLimitsTests(unittest.TestCase):
    def test_legacy_health_unapproved_data_never_contacts_gemini(self):
        pages = [ExtractedPage(1, "Fictional health fixture", "digital")]
        config = Settings(_env_file=None, gemini_api_key="synthetic", document_gemini_mode="disabled")
        with patch.object(intelligence, "get_settings", return_value=config), patch.object(health.genai, "Client") as client:
            with self.assertRaises(intelligence.AnalysisUnavailable):
                health.parse_measurements_with_gemini(pages)
            config.document_gemini_mode = "synthetic"
            config.document_gemini_synthetic_sha256 = intelligence.synthetic_digest(PAGES)
            with self.assertRaises(intelligence.AnalysisUnavailable):
                health.parse_measurements_with_gemini(pages)
            client.assert_not_called()

    def test_legacy_health_approved_fixture_retains_parser(self):
        pages = [ExtractedPage(1, "Fictional measurement: 42 units", "digital")]
        config = Settings(_env_file=None, gemini_api_key="synthetic", document_gemini_mode="synthetic",
                          document_gemini_synthetic_sha256=intelligence.synthetic_digest(pages))
        with patch.object(intelligence, "get_settings", return_value=config), patch.object(health, "get_settings", return_value=config), patch.object(health.genai, "Client") as client:
            response = client.return_value.models.generate_content.return_value
            response.text = '{"measurements":[{"measurement_name":"Fictional measurement","numeric_value":42,"text_value":null,"unit":"units","measured_on":null}]}'
            result = health.parse_measurements_with_gemini(pages)
            self.assertEqual(result.measurements[0].numeric_value, 42)
            client.assert_called_once()

    def test_large_input_never_contacts_gemini_even_when_approved(self):
        pages = [ExtractedPage(1, "fictional " * 20_000, "digital")]
        config = Settings(_env_file=None, gemini_api_key="synthetic", document_gemini_mode="synthetic",
                          document_gemini_synthetic_sha256=intelligence.synthetic_digest(pages))
        with patch.object(intelligence, "get_settings", return_value=config), patch.object(intelligence.genai, "Client") as client:
            self.assertFalse(intelligence.analysis_input_fits(pages))
            with self.assertRaises(intelligence.InvalidAnalysis):
                intelligence.analyze_pages(pages)
            client.assert_not_called()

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
