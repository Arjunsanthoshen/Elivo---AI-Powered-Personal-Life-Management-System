"""Local regression tests for the existing-schema Vault category boundary."""
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

from app.services.document_categories import (
    PENDING_CATEGORY, UNCATEGORISED, assign_pending_category, category_for_classification,
)
from app.services.document_intelligence import analyze_pages, field_rows
from app.services.text_extraction import ExtractedPage
from test_document_intelligence import DOC


def classification(document_type, confidence=0.98, review_status="pending"):
    return {"field_name": "document_classification", "field_value": document_type,
            "confidence_score": confidence, "review_status": review_status}


class MemoryDocuments:
    """Execute the same compare-and-set predicates against a synthetic row."""
    def __init__(self, document):
        self.document = dict(document)
        self.updates = []

    def table(self, name):
        assert name == "documents"
        return self

    def update(self, changes):
        self.changes = changes
        self.conditions = {}
        return self

    def eq(self, key, value):
        self.conditions[key] = value
        return self

    def execute(self):
        self.updates.append((self.changes, dict(self.conditions)))
        if all(self.document.get(key) == value for key, value in self.conditions.items()):
            self.document.update(self.changes)
            return SimpleNamespace(data=[dict(self.document)])
        return SimpleNamespace(data=[])


class CategoryTests(unittest.TestCase):
    def test_every_supported_category_and_confidence_threshold(self):
        examples = {
            "identity_document": "Personal", "personal_document": "Personal",
            "education_certificate": "Education", "mark_sheet": "Education",
            "invoice": "Finance", "receipt": "Finance", "bank_statement": "Finance",
            "tax_document": "Finance", "utility_bill": "Finance",
            "medical_report": "Health", "insurance_policy": "Insurance", "contract": "Other",
        }
        for document_type, expected in examples.items():
            with self.subTest(document_type=document_type):
                self.assertEqual(category_for_classification(classification(document_type, 0.80)), expected)
                self.assertEqual(category_for_classification(classification(document_type, 0.79)), UNCATEGORISED)
        for document_type in ("other", "unknown_type"):
            self.assertEqual(category_for_classification(classification(document_type)), UNCATEGORISED)
        for invalid in (None, True, "bad", float("nan"), float("inf"), 1.2, -0.1):
            self.assertEqual(category_for_classification(classification("invoice", invalid)), UNCATEGORISED)
        self.assertEqual(category_for_classification(classification("invoice", "0.98")), "Finance")
        self.assertEqual(category_for_classification(classification("invoice", review_status="dismissed")), UNCATEGORISED)

    def test_actual_rule_analysis_assigns_categories_and_abstains(self):
        fixtures = {
            "DRIVING LICENCE\nLicence Number: DL-TEST-001": "Personal",
            "DEGREE CERTIFICATE\nInstitution: Fictional University": "Education",
            "MARK SHEET\nRoll No: R-001": "Education",
            "TAX INVOICE\nInvoice No: INV-TEST-001": "Finance",
            "BANK STATEMENT\nAccount No: 0000123456": "Finance",
            "ELECTRICITY BILL\nBill No: P-123": "Finance",
            "FORM 16\nAssessment Year: 2026-27": "Finance",
            "FEE RECEIPT\nReceipt No: R-001": "Finance",
            "PATHOLOGY REPORT\nPatient Name: Fictional Person": "Health",
            "HEALTH INSURANCE POLICY\nPolicy No: POL-001": "Insurance",
            "LEASE AGREEMENT\nAgreement No: A-001": "Other",
            "BIRTH CERTIFICATE\nCertificate No: BC-001": "Personal",
            "INVOICE\nRECEIPT": UNCATEGORISED,
            "Unlabelled notes\nDocument Number: TEST-001": UNCATEGORISED,
            "Invoice No: TEST-001": UNCATEGORISED,
        }
        for text, expected in fixtures.items():
            with self.subTest(text=text):
                document = {**DOC, "document_type": PENDING_CATEGORY}
                pages = [ExtractedPage(1, text, "digital")]
                fields = field_rows(document, pages, analyze_pages(pages))
                database = MemoryDocuments(document)
                assign_pending_category(database, document, fields)
                self.assertEqual(database.document["document_type"], expected)

    def test_cas_ensures_manual_corrections_and_existing_categories_win(self):
        pending = {**DOC, "document_type": PENDING_CATEGORY}
        db = MemoryDocuments(pending)
        assign_pending_category(db, pending, [classification("identity_document")])
        self.assertEqual(db.document["document_type"], "Personal")
        self.assertEqual(db.updates[0][1], {"id": DOC["id"], "owner_user_id": DOC["owner_user_id"],
                                          "storage_path": DOC["storage_path"], "document_type": PENDING_CATEGORY})
        # Simulate a manual correction after the worker loaded the original
        # pending row, including a deliberate choice to leave it uncategorised.
        for correction in ("Finance", "Health", UNCATEGORISED):
            db.document["document_type"] = correction
            assign_pending_category(db, pending, [classification("identity_document")])
            self.assertEqual(db.document["document_type"], correction)
        manual = Mock()
        assign_pending_category(manual, {**DOC, "document_type": "Insurance"}, [classification("invoice")])
        manual.table.assert_not_called()
        # A different owner or replacement storage path cannot be categorised.
        for replacement in ({"owner_user_id": "other"}, {"storage_path": "another.pdf"}):
            db = MemoryDocuments({**pending, **replacement})
            assign_pending_category(db, pending, [classification("identity_document")])
            self.assertEqual(db.document["document_type"], PENDING_CATEGORY)
        with self.assertRaises(ValueError):
            assign_pending_category(Mock(), pending, [])
