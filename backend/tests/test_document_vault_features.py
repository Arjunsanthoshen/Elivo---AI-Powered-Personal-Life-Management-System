import unittest
from unittest.mock import patch
from uuid import uuid4, UUID
from fastapi import Response

from app.core.supabase import AuthenticatedUser
from app.routers import documents
from app.services import document_review_batch as batch, profile_reconciliation as reconciliation
from app.services.document_intelligence import ENGINE_VERSION, VERSION_FIELD
from test_profile_reconciliation import Database, OWNER, OTHER, FAMILY


class VaultFeatures(unittest.TestCase):
    def setUp(self):
        self.db = Database()

    def document(self, values, **kw):
        return self.db.document({"document_classification": "driving_licence", VERSION_FIELD: ENGINE_VERSION, **values}, **kw)

    def test_deadlines_only_and_atomic_decisions(self):
        doc = self.document({"date_of_birth": "1990-04-19", "issue_date": "2025-01-01",
                             "expiry_date": "2035-12-31", "renewal_date": "2034-01-01",
                             "due_date": "2030-05-01", "deadline": "2031-06-01",
                             "submission_date": "2024-01-01"})
        result = reconciliation.review_document(self.db, OWNER, doc)
        reminders = result["reminder_proposals"]
        self.assertEqual({r["date"] for r in reminders}, {"2035-12-31", "2034-01-01", "2030-05-01", "2031-06-01"})
        self.assertTrue(result["needs_review"])
        document, trusted, fields = reconciliation.document_review(self.db, OWNER, doc)
        body = {"request_id": str(uuid4()), "snapshot": result["snapshot"],
                "changes": [{"field_id": row["id"], "action": "remove"} for row in fields if row["id"] in result["routine_fields"]],
                "reminders": [{"id": r["id"], "action": "accept" if i == 0 else "remove", "date": "2035-01-02"}
                              for i, r in enumerate(reminders)]}
        plan = batch.prepare(document, trusted, fields, body)
        self.assertEqual(len(plan["reminder_changes"]), 4)
        self.assertEqual(sum(r["action"] == "accept" for r in plan["reminder_changes"]), 1)
        with self.assertRaises(batch.BatchValidationError):
            batch.prepare(document, trusted, fields, {**body, "reminders": []})
        with self.assertRaises(batch.BatchValidationError):
            batch.prepare(document, trusted, fields, {**body, "reminders": [{**body["reminders"][0], "date": "2035-02-30"}, *body["reminders"][1:]]})
        document["reviewed_deadlines"] = {r["key"]: r["action"] for r in plan["reminder_changes"]}
        from app.services.document_deadlines import proposals
        self.assertEqual(proposals(document, fields), [])

    def test_vehicle_insurance_and_fitness_validity_create_document_reminders(self):
        from app.services.document_deadlines import proposals
        doc = self.db.document({"document_classification": "vehicle_registration_certificate",
                                "insurance_valid_until": "2036-04-05", "fitness_valid_until": "2037-05-06",
                                VERSION_FIELD: ENGINE_VERSION})
        document, _, fields = reconciliation.document_review(self.db, OWNER, doc)
        found = proposals(document, fields)
        self.assertEqual({row["title"] for row in found}, {"Insurance Expiry", "Fitness Expiry"})
        self.assertEqual({row["date"] for row in found}, {"2036-04-05", "2037-05-06"})

    def test_skip_matching_and_metadata_but_not_conflicts_or_ambiguity(self):
        matching = self.document({"full_name": "FICTIONAL PERSON", "issue_date": "2025-01-01", "page_count": "2"})
        self.assertFalse(reconciliation.review_document(self.db, OWNER, matching)["needs_review"])
        conflict = self.document({"city": "Mumbai"})
        self.assertTrue(reconciliation.review_document(self.db, OWNER, conflict)["needs_review"])
        ambiguous = self.document({})
        marker = next(r for r in self.db.tables["document_fields"] if r["document_id"] == ambiguous and r["field_name"] == VERSION_FIELD)
        marker["normalized_value"] = '["date_of_birth"]'
        self.assertTrue(reconciliation.review_document(self.db, OWNER, ambiguous)["needs_review"])

    def test_hash_lookup_account_and_family_scope(self):
        sha = "a" * 64
        own = self.document({})
        family = self.document({}, family=FAMILY)
        other = self.document({}, owner=OTHER)
        for row in self.db.tables["documents"]:
            row.update(content_sha256=sha, file_size_bytes=42)
        def lookup(owner, family_id=None):
            with patch.object(documents, "get_user_client", return_value=self.db):
                return documents.find_duplicate(documents.DuplicateLookup(sha256=sha, size=42, family_profile_id=family_id), Response(), AuthenticatedUser(id=owner, access_token="test"))["document_id"]
        self.assertEqual(lookup(OWNER), own)
        self.assertEqual(lookup(OWNER, UUID(FAMILY)), family)
        self.assertEqual(lookup(OTHER), other)

    def test_legacy_lookup_downloads_only_same_subject_possible_matches(self):
        from hashlib import sha256
        from unittest.mock import Mock
        from test_profile_reconciliation import Query

        class LegacyQuery(Query):
            def or_(self, expression):
                size = int(expression.split(",")[0].rsplit(".", 1)[-1])
                self.filters.append(lambda row: row.get("file_size_bytes") in (None, size))
                return self

        class LegacyDatabase(Database):
            def table(self, name):
                return LegacyQuery(self, name)

        db = LegacyDatabase()
        matching = db.document({})
        nonmatching = db.document({})
        foreign = db.document({}, owner=OTHER)
        family = db.document({}, family=FAMILY)
        original = b"fictional PDF bytes"
        candidates = {}
        for row in db.tables["documents"]:
            row.update(content_sha256=None, file_size_bytes=len(original))
            candidates[row["storage_path"]] = original if row["id"] != nonmatching else b"x" * len(original)
        db.storage = Mock()
        download = db.storage.from_.return_value.download
        download.side_effect = candidates.__getitem__
        user = AuthenticatedUser(id=OWNER, access_token="test")
        body = documents.DuplicateLookup(sha256=sha256(original).hexdigest(), size=len(original))
        with patch.object(documents, "get_user_client", return_value=db):
            self.assertEqual(documents.find_duplicate(body, Response(), user)["document_id"], matching)
        downloaded = {call.args[0] for call in download.call_args_list}
        self.assertFalse(any(foreign in path or family in path for path in downloaded))
        self.assertTrue(any(matching in path for path in downloaded))

    def test_duplicate_route_requires_authentication_and_rejects_malformed_json(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        api = FastAPI()
        api.include_router(documents.router)
        client = TestClient(api)
        url = "/api/documents/duplicate"
        self.assertEqual(client.post(url, json={"sha256": "a" * 64, "size": 42}).status_code, 401)
        api.dependency_overrides[documents.get_current_user] = lambda: AuthenticatedUser(id=OWNER, access_token="synthetic")
        for body in ({"sha256": None, "size": 42}, {"sha256": "a" * 64, "size": 0}, {"sha256": "a" * 64, "size": True},
                     {"sha256": "a" * 64, "size": 42, "owner_user_id": OTHER}):
            self.assertEqual(client.post(url, json=body).status_code, 422)
