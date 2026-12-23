"""Exercise the saved-field upgrade path with realistic, fictional documents."""
from copy import deepcopy
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from uuid import UUID, uuid5

from fastapi import Response

from app.core.supabase import AuthenticatedUser
from app.routers import documents
from app.services import document_intelligence as intelligence
from app.services.text_extraction import ExtractedPage
from test_document_intelligence import DOC, DOC_ID, OWNER


class MemoryFields:
    """Owner-scoped in-memory implementation of the PostgREST field operations."""
    def __init__(self, rows):
        self.rows = {row["id"]: deepcopy(row) for row in rows}
        self.fail_version = False
        self.before_change = None

    def table(self, name):
        assert name == "document_fields"
        return FieldsQuery(self)


class FieldsQuery:
    def __init__(self, database):
        self.db = database
        self.predicates = {}
        self.exclusions = {}
        self.action = "select"
        self.payload = None
        self.ignore_duplicates = False
        self.bounds = (0, 10000)

    def select(self, *_):
        self.action = "select"
        return self

    def update(self, changes):
        self.action, self.payload = "update", changes
        return self

    def delete(self):
        self.action = "delete"
        return self

    def upsert(self, rows, on_conflict, ignore_duplicates=False):
        assert on_conflict == "id"
        self.action, self.payload = "upsert", rows if isinstance(rows, list) else [rows]
        self.ignore_duplicates = ignore_duplicates
        return self

    def eq(self, name, value):
        self.predicates[name] = value
        return self

    def neq(self, name, value):
        self.exclusions[name] = value
        return self

    def is_(self, name, value):
        assert value == "null"
        self.predicates[name] = None
        return self

    def order(self, *_):
        return self

    def range(self, start, end):
        self.bounds = (start, end + 1)
        return self

    def execute(self):
        if self.action == "upsert":
            for row in self.payload:
                if row["field_name"] == intelligence.VERSION_FIELD and self.db.fail_version:
                    raise OSError("interrupted version write")
                if row["id"] not in self.db.rows or not self.ignore_duplicates:
                    self.db.rows[row["id"]] = deepcopy(row)
            return SimpleNamespace(data=self.payload)
        if self.action in {"update", "delete"} and self.db.before_change:
            hook, self.db.before_change = self.db.before_change, None
            hook(self.db)
        matches = [row for row in self.db.rows.values() if all(row.get(key) == value for key, value in self.predicates.items())
                   and all(row.get(key) != value for key, value in self.exclusions.items())]
        if self.action == "update":
            for row in matches:
                row.update(self.payload)
        elif self.action == "delete":
            for row in matches:
                del self.db.rows[row["id"]]
        start, end = self.bounds
        return SimpleNamespace(data=deepcopy(sorted(matches, key=lambda row: row["id"])[start:end]))


def old_field(name, raw, normalized=None, status="pending", page=1):
    return {"id": str(uuid5(UUID(DOC_ID), name)), "document_id": DOC_ID, "owner_user_id": OWNER,
            "field_name": name, "field_value": raw, "normalized_value": normalized, "review_status": status,
            "page_number": page, "confidence_score": 0.82}


def fields_for(text):
    pages = [ExtractedPage(1, text, "ocr")]
    return intelligence.field_rows(DOC, pages, intelligence.analyze_pages(pages))


LICENCE_TEXT = "INDIAN UNION DRIVING LICENCE (FORM 7)   Licence Number: MH12 20200012345\nName: Fictional Person\nDOB: 19/04/1990\nCity: Original City"


class ReconciliationTests(unittest.TestCase):
    def test_verified_identifier_and_classification_migrate_without_overwriting_review(self):
        old_class = old_field("document_classification", "identity_document", "identity_document", "verified")
        old_number = old_field("document_number", "MH12 20200012345", "USER-CORRECTED-123", "verified")
        old_city = old_field("city", "Original City", "User Corrected City")
        old_name = old_field("full_name", "Earlier Name", "Earlier Name", "dismissed")
        db = MemoryFields([old_class, old_number, old_city, old_name])
        fresh = fields_for(LICENCE_TEXT)
        saved = intelligence.save_fields(db, DOC, fresh)
        names = {row["field_name"]: row for row in saved}
        self.assertEqual(names["document_classification"]["field_value"], "driving_licence")
        self.assertEqual(names["document_parent_classification"], {**old_class, "field_name": "document_parent_classification"})
        self.assertEqual(names["driving_licence_number"], {**old_number, "field_name": "driving_licence_number"})
        self.assertNotIn("document_number", names)
        self.assertEqual(names["city"], old_city)
        self.assertEqual(names["full_name"], old_name)
        self.assertTrue(intelligence.analysis_current(saved))
        self.assertNotIn(intelligence.VERSION_FIELD, {row["field_name"] for row in intelligence.public_fields(saved)})
        self.assertEqual(intelligence.save_fields(db, DOC, fresh), saved)

    def test_generic_identifiers_upgrade_across_document_types(self):
        examples = (
            ("identity_document", "document_number", "ABCDE0000F", "PAN CARD (ORIGINAL)\nPAN: ABCDE0000F", "pan_card", "pan_number"),
            ("identity_document", "document_number", "234567890123", "AADHAAR CARD | Card No: 234567890123", "aadhaar", "aadhaar_number"),
            ("identity_document", "document_number", "Z0000001", "REPUBLIC OF INDIA PASSPORT | Passport No: Z0000001", "passport", "passport_number"),
            ("identity_document", "document_number", "ZZZ0000001", "ELECTORS PHOTO IDENTITY CARD | EPIC: ZZZ0000001", "voter_id", "voter_id_number"),
            ("mark_sheet", "marksheet_number", "TRANS-001", "ACADEMIC TRANSCRIPT | Document Number: TRANS-001", "academic_transcript", "transcript_number"),
            ("invoice", "document_number", "GST-001", "GST TAX INVOICE | Invoice No: GST-001", "tax_invoice", "invoice_number"),
            ("education_certificate", "document_number", "DEG-001", "DEGREE CERTIFICATE | Certificate No: DEG-001", "degree_certificate", "degree_certificate_number"),
            ("receipt", "receipt_number", "FEE-001", "FEE RECEIPT (2026-27)\nReceipt No: FEE-001", "fee_receipt", "fee_receipt_number"),
            ("utility_bill", "invoice_number", "WB-001", "WATER BILL | Bill No: WB-001", "water_bill", "water_bill_number"),
            ("medical_report", "report_number", "LAB-001", "PATHOLOGY REPORT (FINAL)\nReport No: LAB-001", "lab_report", "lab_report_number"),
            ("bank_statement", "document_number", "BC-001", "BANK BALANCE CERTIFICATE | Certificate No: BC-001", "bank_balance_certificate", "bank_certificate_number"),
            ("tax_document", "tax_id", "ABCDE0000F", "FORM 16 (PART B)\nPAN: ABCDE0000F", "form_16", "pan_number"),
            ("contract", "document_number", "AGR-001", "RENT AGREEMENT | Agreement No: AGR-001", "lease_agreement", "agreement_number"),
            ("insurance_policy", "document_number", "POL-001", "MOTOR INSURANCE POLICY | Policy No: POL-001", "motor_insurance_policy", "policy_number"),
            ("personal_document", "certificate_number", "B-001", "BIRTH CERTIFICATE | Certificate No: B-001", "birth_certificate", "birth_certificate_number"),
        )
        for parent, old_name, raw, text, subtype, specific_name in examples:
            with self.subTest(subtype=subtype):
                old = old_field(old_name, raw, raw)
                db = MemoryFields([old_field("document_classification", parent, parent), old])
                result = intelligence.save_fields(db, DOC, fields_for(text))
                names = {row["field_name"]: row for row in result}
                self.assertEqual(names["document_classification"]["field_value"], subtype)
                self.assertEqual(names["document_parent_classification"]["field_value"], parent)
                self.assertEqual(names[specific_name]["id"], old["id"])
                self.assertNotIn(old_name, names)

    def test_reviewed_duplicate_can_replace_generated_duplicate_with_same_evidence(self):
        raw = "MH12 20200012345"
        verified = old_field("document_number", raw, "USER VALUE", "verified")
        duplicate = old_field("driving_licence_number", raw, "MH1220200012345")
        db = MemoryFields([old_field("document_classification", "identity_document"), verified, duplicate])
        result = intelligence.save_fields(db, DOC, fields_for(LICENCE_TEXT))
        specific = [row for row in result if row["field_name"] == "driving_licence_number"]
        self.assertEqual(specific, [{**verified, "field_name": "driving_licence_number"}])
        self.assertNotIn(duplicate["id"], db.rows)

        # A distinct verified specific value and its review decision remain
        # available, even if the current document yields a different proposal.
        generic = old_field("document_number", raw, "MH1220200012345")
        distinct = old_field("driving_licence_number", "OTHER-001", "OTHER-001", "verified")
        db = MemoryFields([generic, distinct])
        saved = intelligence.save_fields(db, DOC, fields_for(LICENCE_TEXT))
        names = {row["field_name"]: row for row in saved}
        self.assertEqual(names["document_number"], generic)
        self.assertEqual(names["driving_licence_number"], distinct)

    def test_partial_save_retry_and_concurrent_review(self):
        old = old_field("document_number", "MH12 20200012345", "MH1220200012345")
        db = MemoryFields([old_field("document_classification", "identity_document"), old])
        fresh = fields_for(LICENCE_TEXT)
        db.before_change = lambda database: database.rows[old["id"]].update(review_status="verified", normalized_value="MY CORRECTION")
        with self.assertRaises(ValueError):
            intelligence.save_fields(db, DOC, fresh)
        self.assertEqual(db.rows[old["id"]]["normalized_value"], "MY CORRECTION")
        db.fail_version = True
        with self.assertRaises(OSError):
            intelligence.save_fields(db, DOC, fresh)
        self.assertFalse(intelligence.analysis_current(intelligence.list_fields(db, DOC)))
        db.fail_version = False
        saved = intelligence.save_fields(db, DOC, fresh)
        self.assertTrue(intelligence.analysis_current(saved))
        self.assertEqual(db.rows[old["id"]]["field_name"], "driving_licence_number")
        self.assertEqual(db.rows[old["id"]]["normalized_value"], "MY CORRECTION")
        self.assertEqual(len(saved), len({row["field_name"] for row in saved}))

    def test_stale_analysis_route_uses_saved_text_and_returns_specific_rows(self):
        old = old_field("document_number", "MH12 20200012345", "MH1220200012345")
        db = MemoryFields([old_field("document_classification", "identity_document"), old])
        document = {**DOC, "document_type": "Personal"}
        user = AuthenticatedUser(id=OWNER, access_token="fictional")
        pages = [ExtractedPage(1, LICENCE_TEXT, "ocr")]
        with patch.object(documents, "get_user_client", return_value=db), patch.object(documents, "get_service_client", return_value=db), \
                patch.object(documents, "owned_document", return_value=document), patch.object(documents, "transition_status", return_value=True), \
                patch.object(documents, "load_analysis_source", return_value=(pages, "licence.pdf")) as load:
            result = documents.analyze_document(UUID(DOC_ID), Response(), user)
            self.assertEqual(result["analysis_status"], "completed")
            self.assertEqual({row["field_name"]: row["field_value"] for row in result["fields"]}["document_classification"], "driving_licence")
            self.assertNotIn("document_number", {row["field_name"] for row in result["fields"]})
            self.assertEqual(documents.analyze_document(UUID(DOC_ID), Response(), user), result)
            load.assert_called_once()
            with patch.object(documents, "extract_owned_pages", return_value=pages) as extract, patch.object(documents, "save_extracted_pages") as save:
                self.assertEqual(documents.analyze_document(UUID(DOC_ID), Response(), user, reprocess=True), result)
                extract.assert_called_once()
                save.assert_called_once()

    def test_receipt_does_not_consume_extraction_capacity_or_get_refreshed(self):
        from app.services.document_review_batch import receipt_id_for
        fresh = fields_for(LICENCE_TEXT)
        receipt = {**old_field(intelligence.REVIEW_RECEIPT_FIELD, "internal-review-receipt"),
                   "id": receipt_id_for(DOC_ID), "confidence_score": None, "page_number": None}
        database = MemoryFields([*fresh, receipt])
        with patch.object(intelligence, "MAX_SAVED_FIELDS", len(fresh) + 2):
            result = intelligence.save_fields(database, DOC, fresh)
        self.assertEqual(database.rows[receipt["id"]], receipt)
        self.assertNotIn(intelligence.REVIEW_RECEIPT_FIELD, {row["field_name"] for row in result})
        self.assertEqual(len(intelligence.public_fields(result)), len(fresh))
