"""Synthetic regressions for privacy-gated extraction provider routing."""
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app.services.document_intelligence import analyze_pages_with_fallback, field_rows
from app.services.groq_extraction import GroqPrivacyError, redact_sensitive_text
from app.services.rule_intelligence.engine import analyze_pages
from app.services.text_extraction import ExtractedPage


def enabled_settings(enabled=True):
    return SimpleNamespace(groq_extraction_enabled=enabled)


class ProviderRoutingTests(unittest.TestCase):
    def test_supported_identity_document_stays_on_rules_engine(self):
        page = ExtractedPage(1, "AADHAAR CARD\nName: Fictional Person\nUID: 2345 6789 0123", "ocr")
        with patch("app.services.groq_extraction.extract_document_fields_with_groq") as groq_call:
            result = analyze_pages_with_fallback([page])
        self.assertEqual(result.classification.effective_type, "aadhaar")
        self.assertIn("aadhaar_number", {field.field_name for field in result.fields})
        groq_call.assert_not_called()

    def test_unfamiliar_document_is_redacted_and_converted_to_shared_analysis(self):
        page = ExtractedPage(1, "COMMUNITY EVENT PASS\nName: Fictional Person\nAadhaar: 2345 6789 0123\nEvent Date: 30 Dec 2026", "ocr")
        payload = {"document_type": "event_pass", "fields": [
            {"field_name": "full_name", "field_value": "Fictional Person", "confidence_score": .91},
            {"field_name": "event_date", "field_value": "30 Dec 2026", "confidence_score": .89},
            {"field_name": "aadhaar_number", "field_value": "2345 6789 0123", "confidence_score": .99},
        ]}
        captured = {}
        def fake_groq(text):
            captured["text"] = text
            from app.services.groq_extraction import GroqExtractedField
            return SimpleNamespace(document_type="event_pass", fields=[GroqExtractedField.model_validate(item) for item in payload["fields"]])
        with patch("app.services.document_intelligence.get_settings", return_value=enabled_settings()), \
                patch("app.services.groq_extraction.extract_document_fields_with_groq", side_effect=fake_groq) as groq_call:
            result = analyze_pages_with_fallback([page])
        sent = captured["text"]
        self.assertNotIn("2345 6789 0123", sent)
        self.assertEqual(result.classification.document_type, "other")
        names = {field.field_name for field in result.fields}
        self.assertEqual(names, {"full_name", "event_date", "event_context"})
        rows = field_rows({"id": "00000000-0000-4000-8000-000000000002", "owner_user_id": "00000000-0000-4000-8000-000000000001"}, [page], result)
        self.assertEqual({row["field_name"] for row in rows} & names, names)
        groq_call.assert_called_once()

    def test_redaction_handles_common_identifiers_and_fails_closed(self):
        raw = (
            "Aadhaar: 2--3//4 5‐6‑7‒8–9―0−1 2\n"
            "UID No\n2 3 4 5\n6 7 8 9\n0 1 2 3\n"
            "PAN: ABCDE1234F\nSpaced PAN: A B C D E 1 2 3 4 F\nP.A.N.: ABCDE 1234 F\n"
            "D.L. No: DL-EXAMPLE-1234\nDriving Licence Number: MH12-FAKE-012345\n"
            "Passport No: P1234567\nVoter ID Number: ABC1234567\nEPIC No: XYZ7654321\n"
            "Bank A/C No: 1234567890123456\nAccount Number: 1234567890123456"
        )
        safe = redact_sensitive_text(raw)
        self.assertEqual(redact_sensitive_text(safe), safe)
        for secret in ("2345", "6789", "0123", "ABCDE1234F", "A B C D E 1 2 3 4 F", "ABCDE 1234 F", "DL-EXAMPLE-1234",
                       "MH12-FAKE-012345", "P1234567", "ABC1234567", "XYZ7654321", "1234567890123456"):
            self.assertNotIn(secret, safe)
        class BrokenPattern:
            @staticmethod
            def sub(*_args, **_kwargs):
                raise RuntimeError("privacy failure")
        with patch("app.services.groq_extraction._LABELLED_ID", BrokenPattern()):
            with self.assertRaises(GroqPrivacyError):
                redact_sensitive_text("Passport No: P1234567")
        unlabelled = redact_sensitive_text("2--3//4 5‐6‑7‒8–9―0−1 2\nA B C D E 1 2 3 4 F\n123456789012345")
        for secret in ("2--3//4", "A B C D E 1 2 3 4 F", "123456789012345"):
            self.assertNotIn(secret, unlabelled)

    def test_review_bypass_examples_are_redacted_or_fail_closed(self):
        examples = {
            "generic PAN shape": "PAN: QWERT 1234 Z",
            "PAN separators": "P.A.N.: Q-W/E_R.T 1-2/3_4 Z",
            "zero width space": "PAN: QWE\u200bRT1234Z",
            "soft hyphen": "PAN: QWER\u00adT1234Z",
            "word joiner": "PAN: QWERT12\u206034Z",
            "passport MRZ": "P<UTOEXAMPLE<<PERSON<<<<<<<<<<<<<<<<<<<<\nQ1234567<8UTO9001012M3001019<<<<<<<<<<<<",
            "IFSC": "IFSC Code: ABCD0123456",
            "voter EPIC": "EPIC No: ABC1234567; backup ID: XYZ7654321",
            "IBAN": "IBAN: GB82 WEST 1234 5698 7654 32",
            "driving licence": "Driving Licence Number: MH-12-EXAMPLE-12345678901234567890",
            "long labelled value": "Passport No: " + "P" * 160,
        }
        needles = ("QWERT1234Z", "QWERT 1234 Z", "Q-W/E_R.T 1-2/3_4 Z", "QWE\u200bRT1234Z",
                   "QWER\u00adT1234Z", "QWERT12\u206034Z", "Q1234567<8UTO", "ABCD0123456",
                   "ABC1234567", "XYZ7654321", "GB82 WEST", "MH-12-EXAMPLE", "P" * 160)
        for name, raw in examples.items():
            with self.subTest(name=name):
                safe = redact_sensitive_text(raw)
                for needle in needles:
                    self.assertNotIn(needle, safe)
                self.assertEqual(redact_sensitive_text(safe), safe)

    def test_post_validation_fails_closed_if_invisible_identifier_survives(self):
        with patch("app.services.groq_extraction._PAN", side_effect=RuntimeError("regex failure")):
            with self.assertRaises(GroqPrivacyError):
                redact_sensitive_text("PAN: QWERT1234Z")

    def test_ordinary_phone_prose_and_account_ending_are_preserved(self):
        text = "Call 9876543210. Your account is active; account ending 1234."
        self.assertEqual(redact_sensitive_text(text), text)

    def test_unlabelled_identifier_formats_are_redacted_without_losing_context(self):
        raw = (
            "Passport P1234567 belongs to nobody. IFSC SBIN0001234. "
            "EPIC XYZ7654321; SWIFT SBININBB123. "
            "IBAN GB82 WEST 1234 5698 7654 32. DL MH12 20200012345. "
            "Call 9876543210 for help."
        )
        safe = redact_sensitive_text(raw)
        for identifier in (
            "P1234567", "SBIN0001234", "XYZ7654321", "SBININBB123",
            "GB82 WEST 1234 5698 7654 32", "MH12 20200012345",
        ):
            self.assertNotIn(identifier, safe)
        self.assertIn("Passport", safe)
        self.assertIn("belongs to nobody.", safe)
        self.assertIn("Call 9876543210 for help.", safe)

    def test_pipe_separated_aadhaar_and_label_values_are_fully_redacted(self):
        examples = (
            ("2345|6789|0123", ("2345", "6789", "0123")),
            ("Account No: 123456 | 987654321", ("123456", "987654321")),
            ("Aadhaar: 2345 6789 0123 | BNZPM2501F", ("2345 6789 0123", "BNZPM2501F")),
        )
        for raw, identifiers in examples:
            with self.subTest(raw=raw):
                safe = redact_sensitive_text(raw)
                for identifier in identifiers:
                    self.assertNotIn(identifier, safe)
                self.assertEqual(redact_sensitive_text(safe), safe)

    def test_mrz_with_leading_whitespace_and_ocr_border_noise_is_removed(self):
        mrz = (
            "   P<UTOEXAMPLE<<PERSON<<<<<<<<<<<<<<<<<<<<<<<<<<<<\n"
            "Q1234567<8UTO9001012M3001019<<<<<<<<<<<<<<<<<<<<"
        )
        noisy = "  >>>|~ " + mrz.replace("\n", "\n  |>> ")
        digit_noise = "1 P<UTOEXAMPLE<<PERSON\n2 Q1234567<8UTO9001012M3001019<<<<<<<<<<<<<<<<<<<<"
        orphan_line2 = "P1234567<9UTO9004191M3512315<<<<<<<<<<<<<<<0"
        for raw in (mrz, noisy, digit_noise, orphan_line2):
            with self.subTest(raw=raw):
                safe = redact_sensitive_text(raw)
                self.assertNotIn("Q1234567", safe)
                self.assertNotIn("P1234567", safe)
                self.assertNotIn("EXAMPLE", safe)
                self.assertNotIn("9004191", safe)
                self.assertIn("[REDACTED_PASSPORT_MRZ]", safe)
                self.assertEqual(redact_sensitive_text(safe), safe)
        ordinary = "Section 1 <Section 2> <div>Hello World</div>"
        self.assertEqual(redact_sensitive_text(ordinary), ordinary)

    def test_non_p_passports_swift_headings_full_iban_dl_and_bank_context_ids(self):
        # 1. Non-P unlabelled passports redacted; ordinary alphanumeric codes preserved.
        for passport in ("K1234567", "A12345678", "Z9876543", "P1234567"):
            with self.subTest(passport=passport):
                safe = redact_sensitive_text(f"Ref {passport} issued")
                self.assertNotIn(passport, safe)
                self.assertIn("[REDACTED_PASSPORT]", safe)
        ordinary_codes = "Invoice INV-2026-001 Order ORD12345678 Ticket T12345 Ref 20260419"
        self.assertEqual(redact_sensitive_text(ordinary_codes), ordinary_codes)

        # 2. Uppercase headings preserved while real unlabelled/labelled BICs redact.
        headings = "DOCUMENT HOSPITAL VERIFIED CUSTOMER TRANSACTION EXAMINATION INSTITUTION TEMPERATURE RESIDENTIAL PASSPORT"
        self.assertEqual(redact_sensitive_text(headings), headings)
        for bic in ("SBININBB123", "HDFCINBBXXX", "CHASUS33", "DEUTDEFF500", "BOFAUS3N"):
            with self.subTest(bic=bic):
                safe = redact_sensitive_text(f"Code {bic} ok")
                self.assertNotIn(bic, safe)
                self.assertIn("[REDACTED_SWIFT]", safe)
        labelled_bic = redact_sensitive_text("SWIFT: SBININBB\nBIC: DEUTDEFF")
        self.assertNotIn("SBININBB", labelled_bic)
        self.assertNotIn("DEUTDEFF", labelled_bic)

        # 3. Full IBAN (including irregular spacing) and DL (including slash/dot) redacted completely.
        self.assertEqual(redact_sensitive_text("GB29 NWBK 6016 1331 9268 19"), "[REDACTED_IBAN]")
        self.assertEqual(redact_sensitive_text("GB29NWBK60161331926819"), "[REDACTED_IBAN]")
        self.assertEqual(redact_sensitive_text("GB 29 NWBK 6016 1331 9268 19"), "[REDACTED_IBAN]")
        self.assertEqual(redact_sensitive_text("GB29NW BK60161331926819"), "[REDACTED_IBAN]")
        self.assertEqual(redact_sensitive_text("MH12 20200012345"), "[REDACTED_DRIVING_LICENCE]")
        self.assertEqual(redact_sensitive_text("MH-12-2020-0012345"), "[REDACTED_DRIVING_LICENCE]")
        self.assertEqual(redact_sensitive_text("MH1220200012345"), "[REDACTED_DRIVING_LICENCE]")
        self.assertEqual(redact_sensitive_text("MH12/2020/0012345"), "[REDACTED_DRIVING_LICENCE]")
        self.assertEqual(redact_sensitive_text("MH.12.2020.0012345"), "[REDACTED_DRIVING_LICENCE]")
        # Invalid/non-IBAN prose with spaces and numbers stays preserved.
        non_iban = "IN 20 26 ORDER DETAILS 12345"
        self.assertEqual(redact_sensitive_text(non_iban), non_iban)

        # 3b. Contextual pure-alpha 8-char BICs redact without harming headings.
        for raw, secret in (
            ("Beneficiary bank DEUTDEFF", "DEUTDEFF"),
            ("Wire transfer HDFCINBB", "HDFCINBB"),
            ("Correspondent SBININBB", "SBININBB"),
            ("Bank code DEUTDEFF", "DEUTDEFF"),
        ):
            with self.subTest(raw=raw):
                safe = redact_sensitive_text(raw)
                self.assertNotIn(secret, safe)
                self.assertIn("[REDACTED_SWIFT]", safe)
                self.assertEqual(redact_sensitive_text(safe), safe)
        heading_ctx = "BANK DOCUMENT TRANSFER VERIFIED ACCOUNT CUSTOMER"
        self.assertEqual(redact_sensitive_text(heading_ctx), heading_ctx)

        # 4. 9–10 digit identifiers in bank context or short bank labels redact; phones stay intact.
        for raw, secret in (
            ("Bank ref 1234567890", "1234567890"),
            ("Beneficiary 123456789", "123456789"),
            ("Acct: 1234567890", "1234567890"),
            ("A/C: 123456789", "123456789"),
            ("Routing: 021000021", "021000021"),
        ):
            with self.subTest(raw=raw):
                safe = redact_sensitive_text(raw)
                self.assertNotIn(secret, safe)
                self.assertEqual(redact_sensitive_text(safe), safe)
        self.assertEqual(redact_sensitive_text("Call 9876543210 for help."), "Call 9876543210 for help.")
        self.assertEqual(redact_sensitive_text("Your account is active; account ending 1234."), "Your account is active; account ending 1234.")

    def test_ocr_line_breaks_inside_identifiers_redact_the_complete_value(self):
        cases = (
            ("prefix MH12\n2020\n0012345 suffix", "prefix [REDACTED_DRIVING_LICENCE] suffix"),
            ("prefix MH\n12/\n2020.\n0012345 suffix", "prefix [REDACTED_DRIVING_LICENCE] suffix"),
            ("prefix GB29NW\nBK60161331926819 suffix", "prefix [REDACTED_IBAN] suffix"),
            ("prefix GB29\nNWBK\n6016\n1331\n9268\n19 suffix", "prefix [REDACTED_IBAN] suffix"),
            ("Bank BIC DEUT DEFF", "Bank BIC [REDACTED_SWIFT]"),
            ("Bank BIC\nDEUT\nDEFF", "Bank BIC\n[REDACTED_SWIFT]"),
        )
        for raw, expected in cases:
            with self.subTest(raw=raw):
                self.assertEqual(redact_sensitive_text(raw), expected)

    def test_ocr_identifier_matching_preserves_ordinary_multiline_text(self):
        ordinary = (
            "DOCUMENT\nHOSPITAL VERIFIED\nName: Fictional Person\n"
            "Account is active\nCall 9876543210\nOrder ORD12345678"
        )
        self.assertEqual(redact_sensitive_text(ordinary), ordinary)
        self.assertEqual(redact_sensitive_text("Bank BIC\nDEUT DEFFIRMATION"), "Bank BIC\nDEUT DEFFIRMATION")

    def test_groq_failure_propagates_without_fallback_to_unsafe_text(self):
        page = ExtractedPage(1, "UNFAMILIAR PASS\nName: Fictional Person", "digital")
        with patch("app.services.document_intelligence.get_settings", return_value=enabled_settings()), \
                patch("app.services.groq_extraction.extract_document_fields_with_groq", side_effect=RuntimeError("offline")) as call:
            with self.assertRaisesRegex(RuntimeError, "offline"):
                analyze_pages_with_fallback([page])
        call.assert_called_once()

    def test_privacy_failure_prevents_every_groq_request(self):
        page = ExtractedPage(1, "UNFAMILIAR PASS\nName: Fictional Person", "digital")
        with patch("app.services.document_intelligence.get_settings", return_value=enabled_settings()), \
                patch("app.services.groq_extraction.redact_sensitive_text", side_effect=GroqPrivacyError("safe failure")), \
                patch("app.services.groq_extraction.extract_document_fields_with_groq") as call:
            with self.assertRaises(GroqPrivacyError):
                analyze_pages_with_fallback([page])
        call.assert_not_called()

    def test_disabled_by_default_and_explicitly_does_not_call_groq(self):
        page = ExtractedPage(1, "UNFAMILIAR PASS\nName: Fictional Person", "digital")
        with patch("app.services.document_intelligence.get_settings", return_value=enabled_settings(False)), \
                patch("app.services.groq_extraction.extract_document_fields_with_groq") as call:
            result = analyze_pages_with_fallback([page])
            disabled = analyze_pages_with_fallback([page], filename="reprocess.pdf")
        self.assertEqual(result.classification.document_type, "other")
        self.assertEqual(disabled.classification.document_type, "other")
        call.assert_not_called()

    def test_groq_field_label_mismatch_is_not_promoted(self):
        page = ExtractedPage(1, "UNFAMILIAR PASS\nEvent Date: 30 Dec 2026", "digital")
        from app.services.groq_extraction import GroqExtractedField
        response = SimpleNamespace(document_type="bus_ticket", fields=[GroqExtractedField(
            field_name="full_name", field_value="30 Dec 2026", confidence_score=.99)])
        with patch("app.services.document_intelligence.get_settings", return_value=enabled_settings()), \
                patch("app.services.groq_extraction.extract_document_fields_with_groq", return_value=response):
            result = analyze_pages_with_fallback([page])
        self.assertNotIn("full_name", {field.field_name for field in result.fields})
        self.assertEqual(result.classification.document_type, "other")


if __name__ == "__main__":
    unittest.main()
