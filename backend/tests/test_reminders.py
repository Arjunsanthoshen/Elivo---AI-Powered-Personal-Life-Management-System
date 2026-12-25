import unittest
from datetime import date, timezone

from fastapi import FastAPI
from fastapi import HTTPException, Response

from app.core.supabase import AuthenticatedUser
from app.routers import reminders
from app.routers import reconciliation as reconciliation_routes
from app.schemas.reminders import ReminderCreate, ReminderUpdate
from app.services.reminders import is_duplicate, normalize_title, state
from app.services import document_review_batch
from test_profile_reconciliation import OWNER, OTHER, FAMILY


class ReminderDb:
    def __init__(self):
        self.rows = []
        self.families = [{"id": FAMILY, "owner_user_id": OWNER}]

    def table(self, name):
        return ReminderQuery(self, name)


class ReminderQuery:
    def __init__(self, db, table):
        self.db, self.name = db, table
        self.filters, self.action, self.payload = [], "select", None

    def select(self, *_): return self
    def eq(self, key, value): self.filters.append((key, value)); return self
    def limit(self, _): return self
    def insert(self, payload): self.action, self.payload = "insert", payload; return self
    def update(self, payload): self.action, self.payload = "update", payload; return self
    def delete(self): self.action = "delete"; return self
    def execute(self):
        from uuid import uuid4
        source = self.db.rows if self.name == "reminders" else self.db.families
        selected = [row for row in source if all(row.get(key) == value for key, value in self.filters)]
        if self.action == "insert":
            row = {"id": str(uuid4()), "status": "active", "reminder_type": "custom", **self.payload}
            source.append(row)
            return type("Result", (), {"data": [row]})()
        if self.action == "update":
            for row in selected: row.update(self.payload)
        if self.action == "delete":
            for row in selected: source.remove(row)
        return type("Result", (), {"data": selected})()


class Reminders(unittest.TestCase):
    def test_normalized_duplicate_key_and_calendar_states(self):
        row = {"id": "a", "title": "  Licence   Expiry ", "due_date": "2035-01-02", "family_profile_id": None}
        self.assertEqual(normalize_title("licence expiry"), "licence expiry")
        self.assertEqual(normalize_title("Licence Expiry (R.C.)"), "licence expiry rc")
        self.assertTrue(is_duplicate(row, "LICENCE expiry!", "2035-01-02"))
        self.assertTrue(is_duplicate(row, "LICENCE expiry", "2035-01-02"))
        self.assertFalse(is_duplicate(row, "Licence expiry", "2035-01-03"))
        self.assertFalse(is_duplicate(row, "Insurance expiry", "2035-01-02"))
        self.assertFalse(is_duplicate({**row, "family_profile_id": FAMILY}, row["title"], row["due_date"], None))
        self.assertEqual(state("2035-01-01", "active", date(2035, 1, 2)), "overdue")
        self.assertEqual(state("2035-01-02", "active", date(2035, 1, 2)), "upcoming")
        self.assertEqual(state("2030-01-01", "completed", date(2035, 1, 2)), "completed")

    def test_authenticated_crud_and_duplicate_api_contract(self):
        db = ReminderDb()
        user = AuthenticatedUser(id=OWNER, access_token="synthetic")
        with unittest.mock.patch.object(reminders, "get_user_client", return_value=db):
            created = reminders.create_reminder(ReminderCreate(title="Licence Expiry", due_date=date(2035, 1, 2)), Response(), user)
            self.assertEqual(created.state, "upcoming")
            with self.assertRaises(HTTPException) as duplicate:
                reminders.create_reminder(ReminderCreate(title=" licence   expiry ", due_date=date(2035, 1, 2)), Response(), user)
            self.assertEqual((duplicate.exception.status_code, duplicate.exception.detail), (409, "Reminder already exists."))
            reminder_id = created.id
            completed = reminders.update_reminder(reminder_id, ReminderUpdate(status="completed"), Response(), user)
            self.assertEqual(completed.state, "completed")
            self.assertEqual(reminders.list_reminders(user, "completed")[0].id, reminder_id)
            rescheduled = reminders.update_reminder(reminder_id, ReminderUpdate(due_date=date(2035, 1, 3)), Response(), user)
            self.assertEqual(rescheduled.due_date, date(2035, 1, 3))
            reminders.delete_reminder(reminder_id, user)
            self.assertEqual(reminders.list_reminders(user, None), [])

    def test_create_rejects_foreign_family_profile(self):
        db = ReminderDb()
        user = AuthenticatedUser(id=OWNER, access_token="synthetic")
        with unittest.mock.patch.object(reminders, "get_user_client", return_value=db):
            with self.assertRaises(HTTPException) as response:
                reminders.create_reminder(ReminderCreate(title="Expiry", due_date=date(2035, 1, 2), family_profile_id=OTHER), Response(), user)
        self.assertEqual(response.exception.status_code, 404)

    def test_document_created_reminder_blocks_manual_create_and_other_titles_dates_and_families_are_allowed(self):
        db = ReminderDb()
        user = AuthenticatedUser(id=OWNER, access_token="synthetic")
        db.rows.append({"id": "doc-created", "owner_user_id": OWNER, "family_profile_id": None,
                        "source_document_id": "document", "title": "Licence Expiry (R.C.)",
                        "due_date": "2035-01-02", "status": "active", "reminder_type": "expiry"})
        with unittest.mock.patch.object(reminders, "get_user_client", return_value=db):
            with self.assertRaises(HTTPException) as duplicate:
                reminders.create_reminder(ReminderCreate(title="licence expiry rc", due_date=date(2035, 1, 2)), Response(), user)
            self.assertEqual((duplicate.exception.status_code, duplicate.exception.detail), (409, "Reminder already exists."))
            self.assertEqual(reminders.create_reminder(ReminderCreate(title="Insurance Expiry", due_date=date(2035, 1, 2)), Response(), user).title, "Insurance Expiry")
            self.assertEqual(reminders.create_reminder(ReminderCreate(title="Licence Expiry (R.C.)", due_date=date(2035, 1, 3)), Response(), user).due_date, date(2035, 1, 3))
            self.assertEqual(reminders.create_reminder(ReminderCreate(title="Licence Expiry (R.C.)", due_date=date(2035, 1, 2), family_profile_id=FAMILY), Response(), user).family_profile_id, FAMILY)

    def test_document_duplicate_23505_maps_to_exact_http_409(self):
        from postgrest.exceptions import APIError
        from uuid import uuid4
        from fastapi import HTTPException
        from app.core.supabase import AuthenticatedUser
        from app.routers.reconciliation import BatchReview

        error = APIError({"code": "23505", "message": "Reminder already exists."})
        body = BatchReview(request_id=uuid4(), snapshot="a" * 64, changes=[])
        with unittest.mock.patch.object(reconciliation_routes, "get_user_client", return_value=object()), \
             unittest.mock.patch.object(document_review_batch, "save", side_effect=error):
            with self.assertRaises(HTTPException) as response:
                reconciliation_routes.save_review(uuid4(), body, Response(), AuthenticatedUser(id=OWNER, access_token="synthetic"))
        self.assertEqual((response.exception.status_code, response.exception.detail), (409, "Reminder already exists."))

    def test_preserves_explicit_midnight_utc_collisions_without_affecting_date_only(self):
        # Explicit 05:30 AM IST (UTC+05:30) collides with 00:00:00Z -> marked with 1 ms sentinel.
        ist = ReminderCreate(title="Early IST", due_date=date(2026, 12, 30), reminder_at="2026-12-30T05:30:00+05:30")
        self.assertEqual(ist.reminder_at.microsecond, 1000)
        # Explicit 19:00 EST (UTC-05:00) on 29th collides with 2026-12-30T00:00:00Z.
        est = ReminderCreate(title="Evening EST", due_date=date(2026, 12, 29), reminder_at="2026-12-29T19:00:00-05:00")
        self.assertEqual(est.reminder_at.microsecond, 1000)
        # Update path preserves explicit 05:30 AM IST too.
        upd = ReminderUpdate(reminder_at="2026-12-30T05:30:00+05:30")
        self.assertEqual(upd.reminder_at.microsecond, 1000)
        # Already-marked explicit UTC midnight (e.g. 00:00 in UTC) stays marked.
        utc_explicit = ReminderCreate(title="Midnight UTC", due_date=date(2026, 12, 30), reminder_at="2026-12-30T00:00:00.001Z")
        self.assertEqual(utc_explicit.reminder_at.microsecond, 1000)
        # Date-only midnight UTC placeholder stays untouched at microsecond 0.
        date_only = ReminderCreate(title="Date only", due_date=date(2026, 12, 30), reminder_at="2026-12-30T00:00:00.000Z")
        self.assertEqual(date_only.reminder_at.microsecond, 0)
        # Non-colliding explicit time stays untouched.
        regular = ReminderCreate(title="Afternoon", due_date=date(2026, 12, 30), reminder_at="2026-12-30T14:30:00+05:30")
        self.assertEqual(regular.reminder_at.microsecond, 0)

        # Full CRUD round-trip preserves the 1 ms sentinel (both in-memory offset and UTC instant).
        db = ReminderDb()
        user = AuthenticatedUser(id=OWNER, access_token="synthetic")
        with unittest.mock.patch.object(reminders, "get_user_client", return_value=db):
            created = reminders.create_reminder(ist, Response(), user)
            self.assertEqual(created.model_dump(mode="json")["reminder_at"], "2026-12-30T05:30:00.001000+05:30")
            self.assertEqual(created.reminder_at.astimezone(timezone.utc).isoformat(), "2026-12-30T00:00:00.001000+00:00")


if __name__ == "__main__":
    unittest.main()
