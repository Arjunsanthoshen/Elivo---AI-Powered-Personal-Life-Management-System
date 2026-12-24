"""Regression tests for independent trusted facts and scoped review decisions."""
from copy import deepcopy
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import UUID, uuid4

from fastapi import HTTPException, Response

from app.core.supabase import AuthenticatedUser
from app.routers import reconciliation as routes
from app.services import profile_reconciliation as service
from app.services.document_extraction import DocumentNotFound

OWNER, OTHER, FAMILY = (str(uuid4()) for _ in range(3))


class Database:
    def __init__(self):
        self.tables = {name: [] for name in ("documents", "document_fields", "profiles", "profile_items", "family_profiles")}
        self.before_update = None
        self.tables["profiles"].extend([{"user_id": OWNER, "full_name": "Fictional Person", "city": "Pune", "date_of_birth": "1990-04-19", "phone": "+919876543210"},
                                        {"user_id": OTHER, "full_name": "Other Person", "city": "Delhi"}])
        self.tables["family_profiles"].append({"id": FAMILY, "owner_user_id": OWNER, "full_name": "Fictional Member", "date_of_birth": None})

    def table(self, name):
        return Query(self, name)

    def document(self, field_values, owner=OWNER, family=None):
        identifier = str(uuid4())
        self.tables["documents"].append({"id": identifier, "owner_user_id": owner, "title": "Synthetic file", "family_profile_id": family,
                                        "storage_path": f"{owner}/vault/{identifier}.pdf", "processing_status": "completed"})
        for field, value in field_values.items():
            self.tables["document_fields"].append({"id": str(uuid4()), "document_id": identifier, "owner_user_id": owner, "field_name": field,
                                                  "field_value": value, "normalized_value": value, "review_status": "pending", "confidence_score": .9, "page_number": 1})
        return identifier

    def delete_document(self, identifier):
        self.tables["documents"] = [r for r in self.tables["documents"] if r["id"] != identifier]
        self.tables["document_fields"] = [r for r in self.tables["document_fields"] if r["document_id"] != identifier]
        for row in self.tables["profile_items"]:
            if row.get("source_document_id") == identifier:
                row["source_document_id"] = None


class Query:
    def __init__(self, db, table):
        self.db, self.table = db, table
        self.filters = []
        self.action = "select"
        self.payload = None
        self.bounds = (0, 100000)
        self.conflict = "id"

    def select(self, *_): return self
    def order(self, *_): return self
    def range(self, start, stop): self.bounds = start, stop + 1; return self
    def limit(self, count): return self.range(0, count - 1)
    def eq(self, key, value): self.filters.append(lambda row: row.get(key) == value); return self
    def neq(self, key, value): self.filters.append(lambda row: row.get(key) != value); return self
    def is_(self, key, value): assert value == "null"; return self.eq(key, None)
    def in_(self, key, values): self.filters.append(lambda row: row.get(key) in values); return self
    def update(self, payload): self.action, self.payload = "update", payload; return self
    def delete(self): self.action = "delete"; return self
    def upsert(self, payload, on_conflict, ignore_duplicates):
        self.action, self.payload, self.conflict = "upsert", payload, on_conflict
        assert ignore_duplicates
        return self

    def execute(self):
        table = self.db.tables[self.table]
        if self.action == "upsert":
            if not any(row.get(self.conflict) == self.payload[self.conflict] for row in table):
                table.append(deepcopy(self.payload))
            return SimpleNamespace(data=[])
        if self.action == "update" and self.db.before_update:
            hook, self.db.before_update = self.db.before_update, None
            hook(self.db)
        selected = [row for row in table if all(predicate(row) for predicate in self.filters)]
        if self.action == "delete":
            removed = [deepcopy(row) for row in selected]
            self.db.tables[self.table] = [row for row in table if row not in selected]
            return SimpleNamespace(data=removed)
        if self.action == "update":
            for row in selected:
                row.update(self.payload)
        start, end = self.bounds
        return SimpleNamespace(data=deepcopy(selected[start:end]))


class ReconciliationTests(unittest.TestCase):
    def setUp(self):
        self.db = Database()

    def proposals(self, document, owner=OWNER):
        return {p["field_name"]: p for p in service.review_document(self.db, owner, document)["suggestions"]}

    def decide(self, proposal, decision="accept", value=None, owner=OWNER):
        return service.resolve(self.db, owner, proposal["document_id"], proposal["id"], proposal["token"], decision, value)

    def test_matching_normalization_and_low_value_metadata(self):
        document = self.db.document({"full_name": "  FICTIONAL   PERSON ", "date_of_birth": "19/04/1990", "phone": "+91 98765-43210", "city": "pune", "document_classification": "driving_licence", "page_count": "1", "invoice_number": "INV-1"})
        result = service.review_document(self.db, OWNER, document)
        self.assertEqual({p["state"] for p in result["suggestions"]}, {"matching"})
        displayed = {row["field_name"] for row in self.db.tables["document_fields"] if row["id"] in result["routine_fields"]}
        self.assertNotIn("document_classification", displayed)
        self.assertNotIn("page_count", displayed)
        self.assertIn("invoice_number", displayed)
        self.assertTrue(all(row["review_status"] == "pending" for row in self.db.tables["document_fields"]))

    def test_accept_conflict_and_delete_keeps_trusted_information_and_history(self):
        document = self.db.document({"city": "Mumbai", "driving_licence_number": "MH12 20200012345"})
        proposals = self.proposals(document)
        self.assertEqual(proposals["city"]["state"], "conflict")
        self.assertEqual(self.db.tables["profiles"][0]["city"], "Pune")
        self.decide(proposals["city"])
        self.decide(proposals["driving_licence_number"])
        self.db.delete_document(document)
        self.assertEqual(self.db.tables["profiles"][0]["city"], "Mumbai")
        accepted = service.trusted_items(self.db, OWNER, None)
        self.assertIn(("driving_licence_number", "MH1220200012345", False), {(r["field_name"], r["value"], r["historical"]) for r in accepted})
        self.assertIn(("city", "Pune", True), {(r["field_name"], r["value"], r["historical"]) for r in accepted})
        again = self.db.document({"city": "Pune", "driving_licence_number": "mh12-20200012345"})
        self.assertEqual(self.proposals(again)["city"]["state"], "conflict")
        self.assertEqual(self.proposals(again)["driving_licence_number"]["state"], "matching")

    def test_retaining_existing_conflict_is_persistent_and_never_overwrites(self):
        document = self.db.document({"city": "Mumbai"})
        self.decide(self.proposals(document)["city"], "retain")
        self.assertEqual(self.db.tables["profiles"][0]["city"], "Pune")
        self.assertEqual(self.proposals(document)["city"]["state"], "dismissed")

    def test_new_proposals_and_concurrent_profile_edits(self):
        document = self.db.document({"address_line": "2 Fictional Road", "city": "Mumbai"})
        proposals = self.proposals(document)
        self.assertEqual(proposals["address_line"]["state"], "new")
        self.decide(proposals["address_line"])
        self.db.tables["profiles"][0]["city"] = "Chennai"
        with self.assertRaises(service.ReconciliationChanged):
            self.decide(proposals["city"])
        fresh = self.proposals(document)["city"]
        self.db.before_update = lambda db: db.tables["profiles"][0].update(city="Kochi")
        with self.assertRaises(service.ReconciliationChanged):
            self.decide(fresh)
        self.assertEqual(self.db.tables["profiles"][0]["city"], "Kochi")

    def test_taluk_document_value_is_saved_only_after_review_acceptance(self):
        document = self.db.document({"taluk": "Example Taluk"})
        proposal = self.proposals(document)["taluk"]
        self.assertEqual(proposal["state"], "new")
        self.assertFalse(any(item["field_name"] == "taluk" for item in service.trusted_items(self.db, OWNER, None)))
        self.decide(proposal)
        self.assertIn(("taluk", "Example Taluk", False),
                      {(item["field_name"], item["value"], item["historical"])
                       for item in service.trusted_items(self.db, OWNER, None)})

    def test_taluk_reconciles_as_singleton_and_archives_replaced_value(self):
        first = self.db.document({"taluk": "Example Taluk"})
        self.decide(self.proposals(first)["taluk"])

        same = self.db.document({"taluk": "EXAMPLE TALUK"})
        self.assertEqual(self.proposals(same)["taluk"]["state"], "matching")

        changed = self.db.document({"taluk": "Different Taluk"})
        proposal = self.proposals(changed)["taluk"]
        self.assertEqual(proposal["state"], "conflict")
        self.decide(proposal)

        items = service.trusted_items(self.db, OWNER, None)
        current = [item for item in items if item["field_name"] == "taluk" and not item["historical"]]
        history = [item for item in items if item["field_name"] == "taluk" and item["historical"]]
        self.assertEqual([item["value"] for item in current], ["Different Taluk"])
        self.assertEqual([item["value"] for item in history], ["Example Taluk"])

    def test_family_and_account_isolation(self):
        document = self.db.document({"full_name": "Updated Family Name", "pan_number": "ABCDE0000F", "city": "Jaipur"}, family=FAMILY)
        proposals = self.proposals(document)
        for proposal in proposals.values():
            self.decide(proposal)
        self.assertEqual(self.db.tables["family_profiles"][0]["full_name"], "Updated Family Name")
        self.assertEqual(self.db.tables["profiles"][0]["full_name"], "Fictional Person")
        self.assertEqual(self.db.tables["profiles"][0]["city"], "Pune")
        self.assertEqual(service.all_suggestions(self.db, OWNER)["suggestions"], [])
        self.assertFalse(service.trusted_items(self.db, OWNER, None))
        self.db.delete_document(document)
        self.assertTrue(any(item["field_name"] == "pan_number" for item in service.trusted_items(self.db, OWNER, FAMILY)))
        with self.assertRaises(DocumentNotFound):
            service.trusted_items(self.db, OTHER, FAMILY)
        foreign = self.db.document({"city": "Delhi"}, owner=OTHER)
        with self.assertRaises(DocumentNotFound):
            self.proposals(foreign)
        mislinked = self.db.document({"city": "Delhi"}, owner=OTHER, family=FAMILY)
        with self.assertRaises(DocumentNotFound):
            self.proposals(mislinked, OTHER)
        with self.assertRaises(DocumentNotFound):
            self.decide(proposals["pan_number"], owner=OTHER)
        with patch.object(routes, "get_user_client", return_value=self.db):
            with self.assertRaises(HTTPException) as error:
                routes.document_suggestions(UUID(foreign), Response(), AuthenticatedUser(id=OWNER, access_token="fictional"))
            self.assertEqual(error.exception.status_code, 404)

    def test_distinct_accounts_and_education_are_repeatable_not_conflicts(self):
        first = self.db.document({"account_number": "000012345678", "bank_name": "First Bank", "degree": "BSc", "institution": "Example University"})
        for field in ("account_number", "degree"):
            self.decide(self.proposals(first)[field])
        self.db.delete_document(first)
        duplicate = self.db.document({"account_number": "0000-12345678", "bank_name": "FIRST BANK", "degree": "BSC", "institution": "Example University"})
        self.assertEqual(self.proposals(duplicate)["account_number"]["state"], "matching")
        self.assertEqual(self.proposals(duplicate)["degree"]["state"], "matching")
        other = self.db.document({"account_number": "000012345678", "bank_name": "Second Bank", "degree": "BSc", "institution": "Another University"})
        self.assertEqual(self.proposals(other)["account_number"]["state"], "new")
        self.assertEqual(self.proposals(other)["degree"]["state"], "new")
        self.decide(self.proposals(other)["account_number"])
        self.assertEqual(len([item for item in service.trusted_items(self.db, OWNER, None) if item["field_name"] == "account_number"]), 2)

    def test_ambiguous_dates_and_masked_accounts_require_review(self):
        doc = self.db.document({"date_of_birth": "11/18/1990", "account_number": "XXXX1234"})
        proposals = self.proposals(doc)
        self.assertEqual(proposals["date_of_birth"]["state"], "needs_review")
        self.assertEqual(proposals["account_number"]["state"], "needs_review")
        with self.assertRaises(ValueError):
            self.decide(proposals["account_number"])
        self.decide(proposals["date_of_birth"], value="19-04-1990")
        self.assertEqual(self.proposals(doc)["date_of_birth"]["state"], "matching")

    def test_competing_new_document_values_remain_visible_to_consistency_check(self):
        self.db.document({"address_line": "10 Fictional Road"})
        self.db.document({"address_line": "20 Fictional Road"})
        proposals = service.all_suggestions(self.db, OWNER)["suggestions"]
        self.assertEqual(len(proposals), 2)
        self.assertTrue(all(p["state"] == "new" and p["competing"] for p in proposals))
        self.decide(proposals[0])
        proposals = service.all_suggestions(self.db, OWNER)["suggestions"]
        self.assertEqual({p["state"] for p in proposals}, {"matching", "conflict"})

    def test_account_email_matches_and_contact_acceptance_is_independent(self):
        doc = self.db.document({"email": "fictional@EXAMPLE.COM"})
        result = service.review_document(self.db, OWNER, doc, "fictional@example.com")
        self.assertEqual(result["suggestions"][0]["state"], "matching")
        other = self.db.document({"email": "contact@example.com"})
        proposal = service.review_document(self.db, OWNER, other, "fictional@example.com")["suggestions"][0]
        self.assertEqual(proposal["state"], "conflict")
        service.resolve(self.db, OWNER, other, proposal["id"], proposal["token"], "accept", None, "fictional@example.com")
        self.assertTrue(any(item["field_name"] == "email" and item["value"] == "contact@example.com" for item in service.trusted_items(self.db, OWNER, None, "fictional@example.com")))
        self.assertEqual(service.review_document(self.db, OWNER, other, "fictional@example.com")["suggestions"][0]["state"], "matching")

    def test_manual_singleton_edit_update_delete_and_history_isolation(self):
        saved = service.save_manual_singleton(self.db, OWNER, "blood_group", "o positive")
        self.assertEqual(saved["value"], "O+")
        # Matches future extracted document automatically
        doc = self.db.document({"blood_group": "O+"})
        self.assertEqual(self.proposals(doc)["blood_group"]["state"], "matching")
        # Manual correction archives old value into history and becomes trusted
        updated = service.save_manual_singleton(self.db, OWNER, "blood_group", "AB-")
        self.assertEqual(updated["value"], "AB-")
        self.assertEqual(self.proposals(doc)["blood_group"]["state"], "conflict")
        items = service.trusted_items(self.db, OWNER, None)
        self.assertIn(("blood_group", "AB-", False), {(i["field_name"], i["value"], i["historical"]) for i in items})
        self.assertIn(("blood_group", "O+", True), {(i["field_name"], i["value"], i["historical"]) for i in items})
        # Rejects invalid values and blocks foreign account edits
        with self.assertRaises(service.InvalidValue):
            service.save_manual_singleton(self.db, OWNER, "blood_group", "INVALID")
        with self.assertRaises(DocumentNotFound):
            service.update_trusted_item(self.db, OTHER, updated["id"], "A+")
        with self.assertRaises(DocumentNotFound):
            service.delete_trusted_item(self.db, OTHER, updated["id"])
        # Family isolation
        fam_saved = service.save_manual_singleton(self.db, OWNER, "blood_group", "B+", FAMILY)
        self.assertEqual(fam_saved["value"], "B+")
        self.assertTrue(any(i["value"] == "AB-" and not i["historical"] for i in service.trusted_items(self.db, OWNER, None)))
        # Delete moves singleton to history and survives cleanly
        service.delete_trusted_item(self.db, OWNER, updated["id"])
        self.assertFalse(any(i["id"] == updated["id"] and not i["historical"] for i in service.trusted_items(self.db, OWNER, None)))
        self.assertTrue(any(i["value"] == "AB-" and i["historical"] for i in service.trusted_items(self.db, OWNER, None)))

    def test_edit_and_delete_additional_record_deduplicates(self):
        doc1 = self.db.document({"account_number": "000012345678", "bank_name": "First Bank"})
        doc2 = self.db.document({"account_number": "000098765432", "bank_name": "First Bank"})
        self.decide(self.proposals(doc1)["account_number"])
        self.decide(self.proposals(doc2)["account_number"])
        self.db.delete_document(doc1)
        self.db.delete_document(doc2)
        records = [i for i in service.trusted_items(self.db, OWNER, None) if not i["historical"]]
        self.assertEqual(len(records), 2)
        # Editing second record to match first deduplicates instead of storing duplicates
        service.update_trusted_item(self.db, OWNER, records[1]["id"], "0000-1234-5678", "First Bank")
        after = [i for i in service.trusted_items(self.db, OWNER, None) if not i["historical"]]
        self.assertEqual(len(after), 1)
        service.delete_trusted_item(self.db, OWNER, after[0]["id"])
        self.assertEqual([i for i in service.trusted_items(self.db, OWNER, None) if not i["historical"]], [])

    def test_full_name_matching_handles_honorifics_punctuation_and_missing_normalized_value(self):
        # Accepted full_name on profile is "Fictional Person".
        for variant in ("Mr. Fictional Person", "Ms. Fictional Person", "Dr. FICTIONAL  PERSON", "Shri Fictional, Person"):
            with self.subTest(variant=variant):
                doc = self.db.document({"full_name": variant})
                self.assertEqual(self.proposals(doc)["full_name"]["state"], "matching")
        # Pending row stored without normalized_value still matches accepted profile name.
        unnormalized = self.db.document({"full_name": "Fictional Person"})
        row = next(r for r in self.db.tables["document_fields"] if r["document_id"] == unnormalized and r["field_name"] == "full_name")
        row["normalized_value"] = None
        row["confidence_score"] = 0.9
        self.assertEqual(self.proposals(unnormalized)["full_name"]["state"], "matching")
        # Genuine name difference still conflicts under Needs Review.
        different = self.db.document({"full_name": "Fictional Q Person"})
        self.assertEqual(self.proposals(different)["full_name"]["state"], "conflict")

    def test_deleted_profile_values_are_treated_as_new_and_persisted_on_reaccept(self):
        from app.services import document_review_batch as batch
        # Save blood_group via review & preserve unrelated profile columns.
        doc1 = self.db.document({"blood_group": "O+"})
        self.decide(self.proposals(doc1)["blood_group"])
        self.assertEqual(self.db.tables["profiles"][0]["city"], "Pune")
        self.assertEqual(self.db.tables["profiles"][0]["full_name"], "Fictional Person")
        current = [i for i in service.trusted_items(self.db, OWNER, None) if not i["historical"]]
        self.assertEqual([(i["field_name"], i["value"]) for i in current], [("blood_group", "O+")])
        # Deleting blood_group must cause re-extracted O+ to show as "new" (not "historical").
        service.save_manual_singleton(self.db, OWNER, "blood_group", "")
        doc2 = self.db.document({"blood_group": "O+"})
        review = service.review_document(self.db, OWNER, doc2)
        proposal = review["suggestions"][0]
        self.assertEqual(proposal["state"], "new")
        self.assertIsNone(proposal["current_value"])
        # Batch save plan must persist O+ back into profile_items without touching unrelated columns.
        doc2_row, trusted2, fields2 = service.document_review(self.db, OWNER, doc2)
        body = {
            "request_id": str(uuid4()),
            "snapshot": review["snapshot"],
            "changes": [{"field_id": fields2[0]["id"], "action": "accept", "value": "O+"}],
        }
        plan = batch.prepare(doc2_row, trusted2, fields2, body)
        self.assertEqual(plan["profile_patch"], {})
        self.assertTrue(any(
            change["op"] == "insert" and change["row"]["label"] == "blood_group" and change["row"]["value"] == "O+"
            for change in plan["item_changes"]
        ))
