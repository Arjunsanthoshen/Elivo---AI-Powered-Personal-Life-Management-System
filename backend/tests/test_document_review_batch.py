"""Batch review preflight, address mapping, and idempotency regressions."""
from copy import deepcopy
from types import SimpleNamespace
import unittest
from pathlib import Path
import re
from pydantic import ValidationError
from unittest.mock import Mock
from uuid import uuid4

from app.services import document_review_batch as batch, profile_reconciliation as reconciliation
from app.services.document_extraction import DocumentNotFound
from app.services.document_intelligence import REVIEW_RECEIPT_FIELD, list_fields
from app.services.document_categories import VAULT_CATEGORIES, UNCATEGORISED
from app.routers.reconciliation import BatchReview
from test_profile_reconciliation import Database, OWNER, OTHER, FAMILY


class BatchTests(unittest.TestCase):
    def setUp(self):
        self.db = Database()
        self.document_id = self.db.document({"permanent_address": "10 Fictional Road", "city": "Mumbai", "date_of_birth": "11/18/1990", "driving_licence_number": "MH12 20200012345", "page_count": "1"})
        self.document, self.trusted, self.fields = reconciliation.document_review(self.db, OWNER, self.document_id)
        self.by_name = {row["field_name"]: row for row in self.fields}

    def body(self):
        return {"request_id": str(uuid4()), "snapshot": batch.review_token(self.document, self.trusted, self.fields), "changes": [
            {"field_id": self.by_name["permanent_address"]["id"], "action": "accept", "value": "11 Fictional Road"},
            {"field_id": self.by_name["city"]["id"], "action": "remove"},
            {"field_id": self.by_name["date_of_birth"]["id"], "action": "accept", "value": "1990-04-19"},
            {"field_id": self.by_name["driving_licence_number"]["id"], "action": "accept", "value": "MH12 20200012345"},
        ], "title": "Fictional Licence", "category": "Personal"}

    def test_address_mapping_and_all_or_nothing_preflight(self):
        result = reconciliation.review_document(self.db, OWNER, self.document_id)
        proposal = next(row for row in result["suggestions"] if row["field_name"] == "permanent_address")
        self.assertEqual(proposal["profile_field"], "address_line")
        self.assertEqual(proposal["state"], "new")
        before = deepcopy(self.db.tables)
        plan = batch.prepare(self.document, self.trusted, self.fields, self.body())
        self.assertEqual(plan["profile_patch"], {"address_line": "11 Fictional Road"})
        self.assertTrue(any(item["row"]["label"] == "driving_licence_number" for item in plan["item_changes"]))
        self.assertEqual(next(row for row in plan["field_changes"] if row["id"] == self.by_name["city"]["id"])["review_status"], "dismissed")
        self.assertEqual(self.db.tables, before)
        self.assertEqual(plan["title"], "Fictional Licence")
        self.assertNotIn(self.by_name["page_count"]["id"], {row["id"] for row in plan["field_changes"]})

    def test_conflict_or_ambiguous_value_prevents_every_write(self):
        body = self.body()
        body["changes"][1].update(action="accept", value="Mumbai")
        body["changes"][2]["value"] = "11/18/1990"
        before = deepcopy(self.db.tables)
        self.db.rpc = Mock()
        with self.assertRaises(batch.BatchValidationError) as err:
            batch.save(self.db, OWNER, self.document_id, body)
        self.assertIn(self.by_name["city"]["id"], err.exception.errors)
        self.assertIn(self.by_name["date_of_birth"]["id"], err.exception.errors)
        self.db.rpc.assert_not_called()
        self.assertEqual(self.db.tables, before)
        body["changes"][1]["replace"] = True
        body["changes"][2]["value"] = "1990-04-19"
        plan = batch.prepare(self.document, self.trusted, self.fields, body)
        self.assertEqual(plan["profile_patch"]["city"], "Mumbai")
        self.assertTrue(any(item["row"]["value"] == "Pune" for item in plan["item_changes"]))

    def test_stale_and_duplicate_payload_and_missing_routine_fail_before_rpc(self):
        body = self.body()
        self.db.rpc = Mock()
        with self.assertRaises(batch.BatchValidationError):
            batch.save(self.db, OWNER, self.document_id, {**body, "changes": body["changes"] + [body["changes"][0]]})
        with self.assertRaises(batch.BatchValidationError):
            batch.save(self.db, OWNER, self.document_id, {**body, "changes": body["changes"][:-1]})
        self.db.tables["profiles"][0]["city"] = "Chennai"
        with self.assertRaises(reconciliation.ReconciliationChanged):
            batch.save(self.db, OWNER, self.document_id, body)
        self.db.rpc.assert_not_called()

    def test_one_rpc_and_idempotent_receipt(self):
        body = self.body()
        self.db.rpc = Mock(return_value=SimpleNamespace(execute=lambda: SimpleNamespace(data={"saved": True, "replayed": False})))
        self.assertTrue(batch.save(self.db, OWNER, self.document_id, body)["saved"])
        self.db.rpc.assert_called_once()
        plan = self.db.rpc.call_args.args[1]["p_plan"]
        self.db.tables["document_fields"].append({"id": plan["receipt_id"], "document_id": self.document_id, "owner_user_id": OWNER,
                                                  "field_name": REVIEW_RECEIPT_FIELD, "field_value": plan["receipt"] + ":" + "a" * 64, "review_status": "pending"})
        self.assertTrue(batch.save(self.db, OWNER, self.document_id, body)["replayed"])
        self.db.rpc.assert_called_once()
        with self.assertRaises(reconciliation.ReconciliationChanged):
            batch.save(self.db, OWNER, self.document_id, {**body, "title": "Changed"})
        self.assertNotIn(REVIEW_RECEIPT_FIELD, [row["field_name"] for row in reconciliation.review_document(self.db, OWNER, self.document_id)["fields"]])

    def test_multiple_address_types_and_family_scope(self):
        doc_id = self.db.document({"current_address": "1 Fictional Lane", "permanent_address": "2 Fictional Lane", "mailing_address": "3 Fictional Lane"}, family=FAMILY)
        doc, trusted, fields = reconciliation.document_review(self.db, OWNER, doc_id)
        props = reconciliation.review_document(self.db, OWNER, doc_id)["suggestions"]
        self.assertEqual({p["field_name"]: p["profile_field"] for p in props}, {"current_address": "address_line", "permanent_address": "permanent_address", "mailing_address": "mailing_address"})
        body = {"request_id": str(uuid4()), "snapshot": batch.review_token(doc, trusted, fields), "changes": [{"field_id": row["id"], "action": "accept", "value": row["field_value"]} for row in fields]}
        plan = batch.prepare(doc, trusted, fields, body)
        self.assertEqual(plan["profile_patch"], {})
        self.assertEqual({op["row"]["category"] for op in plan["item_changes"]}, {f"document_information:{FAMILY}"})
        with self.assertRaises(DocumentNotFound):
            batch.save(self.db, OTHER, doc_id, body)

    def test_extracted_residential_address_is_offered_for_profile(self):
        from app.services.rule_intelligence import analyze_pages
        from app.services.text_extraction import ExtractedPage
        from app.services.document_intelligence import field_rows
        pages = [ExtractedPage(1, "DRIVING LICENCE (FORM 7)\nDL No: MH12 20200012345\nName: Fictional Person\nPermanent Address: 10 Fictional Road\nSample Town, Maharashtra 400001", "digital")]
        result = analyze_pages(pages)
        rows = field_rows(self.document, pages, result)
        proposal = next(reconciliation.compare(self.trusted, self.document, row, rows) for row in rows if row["field_name"] == "permanent_address")
        self.assertEqual(proposal["profile_field"], "address_line")
        self.assertIn("Fictional Road", proposal["value"])

    def test_category_and_profile_label_allowlists_match_application_sources(self):
        root = Path(__file__).resolve().parents[2]
        typescript = (root / "src/components/documents/data.ts").read_text()
        array = re.search(r"export const categories = \[(.*?)\] as const", typescript).group(1)
        vault_values = set(re.findall(r"'([^']+)'", array)) | {UNCATEGORISED}
        sql = (root / "backend/sql/save_document_review.sql").read_text()
        sql_categories = set(re.findall(r"'([^']+)'", re.search(r"vault_categories constant text\[\] := array\[(.*?)\]", sql, re.S).group(1)))
        sql_fields = set(re.findall(r"'([^']+)'", re.search(r"profile_fields constant text\[\] := array\[(.*?)\]", sql, re.S).group(1)))
        self.assertEqual(vault_values, VAULT_CATEGORIES)
        self.assertEqual(vault_values, batch.CATEGORIES)
        self.assertEqual(sql_categories, vault_values)
        self.assertEqual(sql_fields, reconciliation.PROFILE_FIELDS)
        for bad_category in ("All", "auto_pending", "personal", "Uncategorized", "Uncategorised "):
            with self.subTest(category=bad_category), self.assertRaises(batch.BatchValidationError):
                batch.prepare(self.document, self.trusted, self.fields, {**self.body(), "category": bad_category})

    def test_receipt_excluded_from_queries_reconciliation_and_snapshot(self):
        body = self.body()
        plan = batch.prepare(self.document, self.trusted, self.fields, body)
        row = {"id": plan["receipt_id"], "document_id": self.document_id, "owner_user_id": OWNER,
               "field_name": REVIEW_RECEIPT_FIELD, "field_value": plan["receipt"] + ":" + "a" * 64,
               "normalized_value": None, "review_status": "pending", "confidence_score": None, "page_number": None}
        before = reconciliation.review_document(self.db, OWNER, self.document_id)
        suggestions = reconciliation.all_suggestions(self.db, OWNER)
        self.db.tables["document_fields"].append(row)
        self.assertEqual(list_fields(self.db, self.document), self.fields)
        self.assertEqual(reconciliation.review_document(self.db, OWNER, self.document_id), before)
        self.assertEqual(reconciliation.all_suggestions(self.db, OWNER), suggestions)
        self.assertEqual(batch.field_snapshot(self.fields + [row]), batch.field_snapshot(self.fields))
        self.assertIsNone(reconciliation.compare(self.trusted, self.document, row, self.fields + [row]))
        self.assertEqual(batch.routine_ids(self.fields + [row]), batch.routine_ids(self.fields))
        self.assertEqual(batch.read_receipt(self.db, self.document), row["field_value"])
        self.db.tables["document_fields"].append({**row, "id": str(uuid4())})
        with self.assertRaises(reconciliation.ReconciliationChanged):
            batch.save(self.db, OWNER, self.document_id, body)

    def test_api_rejects_unknown_keys_non_boolean_replace_and_invalid_snapshot(self):
        body = self.body()
        BatchReview.model_validate(body)
        for malformed in ({**body, "unexpected": True}, {**body, "snapshot": "z" * 64},
                          {**body, "changes": [{**body["changes"][0], "replace": "true"}]},
                          {**body, "changes": [{**body["changes"][0], "replace": 1}]},
                          {**body, "changes": [{**body["changes"][0], "owner_user_id": OTHER}]}):
            with self.subTest(malformed=malformed), self.assertRaises(ValidationError):
                BatchReview.model_validate(malformed)

    def test_save_reports_persisted_profile_items_and_document_only_fields(self):
        doc_id = self.db.document({
            "permanent_address": "10 Fictional Road",
            "city": "Mumbai",
            "blood_group": "O+",
            "driving_licence_number": "MH12 20200012345",
            "document_number": "DOC-123",
        })
        doc, trusted, fields = reconciliation.document_review(self.db, OWNER, doc_id)
        by_name = {row["field_name"]: row for row in fields}
        body = {
            "request_id": str(uuid4()),
            "snapshot": batch.review_token(doc, trusted, fields),
            "changes": [
                {"field_id": by_name["permanent_address"]["id"], "action": "accept", "value": "10 Fictional Road"},
                {"field_id": by_name["city"]["id"], "action": "accept", "value": "Mumbai", "replace": True},
                {"field_id": by_name["blood_group"]["id"], "action": "accept", "value": "O+"},
                {"field_id": by_name["driving_licence_number"]["id"], "action": "accept", "value": "MH12 20200012345"},
                {"field_id": by_name["document_number"]["id"], "action": "accept", "value": "DOC-123"},
            ],
        }
        rpc = Mock()
        rpc.execute.return_value = SimpleNamespace(data={"saved": True, "replayed": False})
        self.db.rpc = Mock(return_value=rpc)
        result = batch.save(self.db, OWNER, doc_id, body)
        self.assertTrue(result["saved"])
        self.assertEqual(result["saved_profile_fields"], ["address_line", "city"])
        self.assertEqual(result["saved_item_fields"], ["blood_group", "driving_licence_number"])
        self.assertEqual(result["document_only_fields"], ["document_number"])
