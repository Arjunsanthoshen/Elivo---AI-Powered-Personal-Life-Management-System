"""Unit tests for owner-scoped, deterministic Vault intelligent search."""
from copy import deepcopy
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import UUID, uuid4

from fastapi import HTTPException, Response

from app.core.supabase import AuthenticatedUser
from app.routers import documents as routes
from app.services import document_search as search
from app.services.document_extraction import DocumentNotFound

OWNER, OTHER, FAMILY = (str(uuid4()) for _ in range(3))


class FakeQuery:
    def __init__(self, db, table):
        self.db = db
        self.table = table
        self.filters = []
        self.bounds = (0, 10000)

    def select(self, *_): return self
    def order(self, *_): return self
    def range(self, start, stop): self.bounds = (start, stop + 1); return self
    def limit(self, count): return self.range(0, count - 1)
    def eq(self, key, value): self.filters.append(lambda row: row.get(key) == value); return self
    def in_(self, key, values): self.filters.append(lambda row: row.get(key) in values); return self

    def execute(self):
        rows = [row for row in self.db.tables[self.table] if all(pred(row) for pred in self.filters)]
        start, end = self.bounds
        return SimpleNamespace(data=deepcopy(rows[start:end]))


class FakeDB:
    def __init__(self):
        self.tables = {"documents": [], "document_fields": [], "family_profiles": []}
        self.tables["family_profiles"].append({"id": FAMILY, "owner_user_id": OWNER, "full_name": "Member"})

    def table(self, name):
        return FakeQuery(self, name)

    def add_doc(self, title, doc_type="Personal", fields=None, owner=OWNER, family=None):
        doc_id = str(uuid4())
        self.tables["documents"].append({
            "id": doc_id,
            "owner_user_id": owner,
            "family_profile_id": family,
            "title": title,
            "document_type": doc_type,
        })
        for name, value, *rest in (fields or []):
            status = rest[0] if rest else "pending"
            norm = rest[1] if len(rest) > 1 else value
            self.tables["document_fields"].append({
                "id": str(uuid4()),
                "document_id": doc_id,
                "owner_user_id": owner,
                "field_name": name,
                "field_value": value,
                "normalized_value": norm,
                "review_status": status,
            })
        return doc_id


class DocumentSearchTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeDB()

    def test_matches_title_type_category_and_useful_fields_normalized(self):
        dl_id = self.db.add_doc("scan_001.pdf", "Personal", [
            ("document_classification", "driving_licence"),
            ("document_parent_classification", "identity_document"),
            ("document_analysis_version", "1.2"),
            ("full_name", "  Fictional   Person "),
            ("driving_licence_number", "MH12 20200012345"),
            ("date_of_birth", "19/11/1990", "verified", "1990-11-19"),
            ("page_count", "1"),
        ])
        # Specific document type label
        res = search.search_documents(self.db, OWNER, "Driving Licence")
        self.assertEqual([m["document_id"] for m in res["matches"]], [dl_id])
        # Compacted identifier without space
        res = search.search_documents(self.db, OWNER, "mh1220200012345")
        self.assertEqual([m["document_id"] for m in res["matches"]], [dl_id])
        # DD-MM-YYYY matches stored ISO date
        res = search.search_documents(self.db, OWNER, "19-11-1990")
        self.assertEqual([m["document_id"] for m in res["matches"]], [dl_id])
        # Multi-word field name + value
        res = search.search_documents(self.db, OWNER, "personal fictional")
        self.assertEqual([m["document_id"] for m in res["matches"]], [dl_id])

    def test_excludes_internal_metadata_dismissed_fields_and_transaction_receipts(self):
        self.db.add_doc("Document A", "Personal", [
            ("document_parent_classification", "identity_document"),
            ("document_analysis_version", "1.2"),
            ("page_count", "99"),
            ("city", "SecretCity", "dismissed"),
        ])
        self.db.add_doc("Coffee Receipt", "Finance", [
            ("document_classification", "sales_receipt"),
            ("document_parent_classification", "receipt"),
            ("vendor", "BeanShop"),
            ("total_amount", "250"),
        ])
        self.assertEqual(search.search_documents(self.db, OWNER, "identity document")["matches"], [])
        self.assertEqual(search.search_documents(self.db, OWNER, "1.2")["matches"], [])
        self.assertEqual(search.search_documents(self.db, OWNER, "99")["matches"], [])
        self.assertEqual(search.search_documents(self.db, OWNER, "SecretCity")["matches"], [])
        # Transaction receipt excluded even when searching merchant or amount
        self.assertEqual(search.search_documents(self.db, OWNER, "BeanShop")["matches"], [])
        self.assertEqual(search.search_documents(self.db, OWNER, "Coffee")["matches"], [])

    def test_enforces_account_and_family_ownership(self):
        self.db.add_doc("Other PAN", "Personal", [("pan_number", "ABCDE1234F")], owner=OTHER)
        own_id = self.db.add_doc("Own PAN", "Personal", [("pan_number", "ABCDE1234F")], owner=OWNER)
        fam_id = self.db.add_doc("Family PAN", "Personal", [("pan_number", "ABCDE1234F")], owner=OWNER, family=FAMILY)

        all_owned = search.search_documents(self.db, OWNER, "ABCDE1234F")
        self.assertEqual({m["document_id"] for m in all_owned["matches"]}, {own_id, fam_id})

        fam_only = search.search_documents(self.db, OWNER, "ABCDE1234F", family_profile_id=FAMILY)
        self.assertEqual([m["document_id"] for m in fam_only["matches"]], [fam_id])

        with self.assertRaises(DocumentNotFound):
            search.search_documents(self.db, OTHER, "ABCDE1234F", family_profile_id=FAMILY)

        with patch.object(routes, "get_user_client", return_value=self.db):
            with self.assertRaises(HTTPException) as err:
                routes.search_vault_documents(
                    Response(),
                    AuthenticatedUser(id=OTHER, access_token="tok"),
                    q="ABCDE1234F",
                    family_profile_id=UUID(FAMILY),
                )
            self.assertEqual(err.exception.status_code, 404)

    def test_has_pending_review_fields(self):
        pending_doc = self.db.add_doc("Pending", "Personal", [
            ("document_classification", "driving_licence"),
            ("full_name", "Asha"),
        ])
        verified_doc = self.db.add_doc("Verified", "Personal", [
            ("document_classification", "driving_licence"),
            ("document_analysis_version", "1.2"),
            ("full_name", "Asha", "verified"),
            ("city", "Pune", "dismissed"),
        ])
        self.assertTrue(search.has_pending_review_fields(self.db, OWNER, pending_doc))
        self.assertFalse(search.has_pending_review_fields(self.db, OWNER, verified_doc))


if __name__ == "__main__":
    unittest.main()
