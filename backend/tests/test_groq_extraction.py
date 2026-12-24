"""Unit tests for the standalone Phase 1 Groq extraction service."""
from __future__ import annotations

import json
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch

import groq
import httpx

from app.core.config import Settings
from app.services import groq_extraction

SYNTHETIC_DRIVING_LICENCE = (
    "INDIAN UNION DRIVING LICENCE\n"
    "Name: Fictional Person\n"
    "Date of Birth: 19-04-1990\n"
    "Blood Group: O+\n"
    "DL No: MH12 20200012345\n"
    "Valid Until: 31-12-2035\n"
)


def _settings(api_key: str = "gsk_test_fake_secret_value", model: str = "llama-3.3-70b-versatile", enabled: bool = True) -> Settings:
    return Settings(_env_file=None, groq_api_key=api_key, groq_model=model, groq_extraction_enabled=enabled)


def _completion(content: str | None) -> SimpleNamespace:
    return SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=content))]
    )


def _fake_client(response: object | None = None, side_effect: Exception | None = None) -> MagicMock:
    client = MagicMock(spec=groq.Groq)
    client.chat = MagicMock()
    client.chat.completions = MagicMock()
    if side_effect is not None:
        client.chat.completions.create.side_effect = side_effect
    else:
        client.chat.completions.create.return_value = response
    return client


def _status_error(cls, status_code: int, message: str = "upstream failure"):
    request = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    response = httpx.Response(status_code, request=request)
    return cls(message=message, response=response, body={"error": {"message": message}})


class GroqExtractionTests(unittest.TestCase):
    def test_direct_call_is_blocked_when_feature_disabled(self):
        client = _fake_client()
        with patch.object(groq_extraction, "get_settings", return_value=_settings(enabled=False)):
            with self.assertRaisesRegex(groq_extraction.GroqExtractionError, "disabled"):
                groq_extraction.extract_document_fields_with_groq(SYNTHETIC_DRIVING_LICENCE, client=client)
        client.chat.completions.create.assert_not_called()

    def test_extracts_and_validates_synthetic_document_json(self):
        payload = {
            "document_type": "Driving Licence",
            "fields": [
                {"field_name": "Full Name", "field_value": "Fictional Person", "confidence_score": 0.98},
                {"field_name": "date_of_birth", "field_value": "19-04-1990", "confidence_score": 0.95},
                {"field_name": "blood_group", "field_value": "O+", "confidence_score": 0.92},
                {"field_name": "driving_licence_number", "field_value": "MH12 20200012345", "confidence_score": 0.97},
            ],
        }
        client = _fake_client(response=_completion(json.dumps(payload)))

        with patch.object(groq_extraction, "get_settings", return_value=_settings()):
            result = groq_extraction.extract_document_fields_with_groq(SYNTHETIC_DRIVING_LICENCE, client=client)

        self.assertEqual(result.document_type, "driving_licence")
        self.assertEqual(result.model, "llama-3.3-70b-versatile")
        self.assertEqual(len(result.fields), 4)
        self.assertEqual(result.fields[0].field_name, "full_name")
        self.assertEqual(result.fields[0].field_value, "Fictional Person")
        self.assertAlmostEqual(result.fields[0].confidence_score, 0.98)

        kwargs = client.chat.completions.create.call_args.kwargs
        self.assertEqual(kwargs["model"], "llama-3.3-70b-versatile")
        self.assertEqual(kwargs["response_format"], {"type": "json_object"})
        self.assertEqual(kwargs["temperature"], 0.0)
        self.assertIn("Fictional Person", kwargs["messages"][1]["content"])
        self.assertNotIn("MH12 20200012345", kwargs["messages"][1]["content"])

    def test_empty_text_skips_api_call_and_returns_empty_result(self):
        client = _fake_client()
        with patch.object(groq_extraction, "get_settings", return_value=_settings()):
            result = groq_extraction.extract_document_fields_with_groq("   \n\t  ", client=client)

        self.assertEqual(result.document_type, "other")
        self.assertEqual(result.fields, [])
        self.assertEqual(result.model, "llama-3.3-70b-versatile")
        client.chat.completions.create.assert_not_called()

    def test_oversized_text_raises_extraction_error_without_calling_api(self):
        client = _fake_client()
        oversized = "A" * (groq_extraction.MAX_INPUT_CHARS + 1)
        with patch.object(groq_extraction, "get_settings", return_value=_settings()):
            with self.assertRaises(groq_extraction.GroqExtractionError):
                groq_extraction.extract_document_fields_with_groq(oversized, client=client)
        client.chat.completions.create.assert_not_called()

    def test_missing_api_key_or_model_raises_configuration_error(self):
        for api_key, model in (("", "llama-3.3-70b-versatile"), ("   ", "llama-3.3-70b-versatile"), ("gsk_test", "")):
            with self.subTest(api_key=bool(api_key.strip()), model=bool(model.strip())):
                with patch.object(groq_extraction, "get_settings", return_value=_settings(api_key=api_key, model=model)):
                    with self.assertRaises(groq_extraction.GroqConfigurationError):
                        groq_extraction.extract_document_fields_with_groq(SYNTHETIC_DRIVING_LICENCE)

    def test_api_failures_raise_safe_groq_api_error_without_leaking_key_or_text(self):
        secret = "gsk_test_fake_secret_value"
        request = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
        errors = [
            _status_error(groq.AuthenticationError, 401, f"bad key {secret}"),
            _status_error(groq.RateLimitError, 429, "rate limited"),
            _status_error(groq.InternalServerError, 500, "internal error"),
            groq.APITimeoutError(request=request),
            groq.APIConnectionError(request=request),
            groq.GroqError(f"boom {secret}"),
        ]
        for err in errors:
            with self.subTest(error=type(err).__name__):
                client = _fake_client(side_effect=err)
                with patch.object(groq_extraction, "get_settings", return_value=_settings(api_key=secret)):
                    with self.assertRaises(groq_extraction.GroqAPIError) as ctx:
                        groq_extraction.extract_document_fields_with_groq(SYNTHETIC_DRIVING_LICENCE, client=client)
                msg = str(ctx.exception)
                self.assertNotIn(secret, msg)
                self.assertNotIn("Fictional Person", msg)

    def test_invalid_responses_raise_response_error(self):
        bad_payloads = [
            None,
            "",
            "not json",
            "[]",
            json.dumps({"fields": []}),  # missing document_type
            json.dumps({"document_type": "invoice", "unexpected": True, "fields": []}),  # extra key
            json.dumps({"document_type": "123invalid", "fields": []}),  # bad identifier
            json.dumps({"document_type": "invoice", "fields": [{"field_name": "total", "field_value": "100", "confidence_score": 1.5}]}),
            json.dumps({"document_type": "invoice", "fields": [{"field_name": "total", "field_value": "100", "confidence_score": -0.1}]}),
            json.dumps({"document_type": "invoice", "fields": [{"field_name": "total", "field_value": "100", "confidence_score": True}]}),
            json.dumps({"document_type": "invoice", "fields": [{"field_name": "total", "field_value": "   ", "confidence_score": 0.5}]}),
            json.dumps({"document_type": "invoice", "fields": [{"field_name": "total", "field_value": "100"}]}),
            json.dumps({"document_type": "invoice", "fields": [{"field_name": "arbitrary_text", "field_value": "100", "confidence_score": 0.5}]}),
            json.dumps({"document_type": "invoice", "fields": [{"field_name": "total_amount", "field_value": 100, "confidence_score": 0.5}]}),
        ]
        for content in bad_payloads:
            with self.subTest(content=content):
                client = _fake_client(response=_completion(content))
                with patch.object(groq_extraction, "get_settings", return_value=_settings()):
                    with self.assertRaises(groq_extraction.GroqResponseError):
                        groq_extraction.extract_document_fields_with_groq(SYNTHETIC_DRIVING_LICENCE, client=client)

    def test_empty_choices_raises_response_error(self):
        client = _fake_client(response=SimpleNamespace(choices=[]))
        with patch.object(groq_extraction, "get_settings", return_value=_settings()):
            with self.assertRaises(groq_extraction.GroqResponseError):
                groq_extraction.extract_document_fields_with_groq(SYNTHETIC_DRIVING_LICENCE, client=client)


if __name__ == "__main__":
    unittest.main()
