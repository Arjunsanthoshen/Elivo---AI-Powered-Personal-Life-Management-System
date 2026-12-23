"""Clock-aware reminder and expiry regressions using fictional local documents."""
import unittest
from datetime import datetime
from uuid import uuid4
from zoneinfo import ZoneInfo

from app.services import document_deadlines as deadlines
from app.services import document_review_batch as batch
from app.services import profile_reconciliation as reconciliation
from app.services.document_intelligence import analyze_pages, field_rows
from app.services.text_extraction import ExtractedPage
from test_profile_reconciliation import Database, OWNER

NOW = datetime(2035, 6, 1, 12, 0, tzinfo=ZoneInfo("Asia/Kolkata"))


class FutureDeadlines(unittest.TestCase):
    def document(self, values):
        db = Database()
        identifier = db.document(values)
        doc, trusted, fields = reconciliation.document_review(db, OWNER, identifier)
        return db, doc, trusted, fields

    def test_only_future_dates_and_same_day_future_clock(self):
        _, doc, _, fields = self.document({
            "document_classification": "driving_licence", "date_of_birth": "1990-01-01",
            "issue_date": "2036-01-01", "expiry_date": "2034-06-01",
            "renewal_date": "2035-07-01", "due_date": "2035-05-31",
            "journey_date": "2035-06-01", "departure_time": "11:45",
            "deadline": "2035-06-01", "appointment_date": "2035-06-01",
            "event_time:appointment_date": "13:30", "receipt_date": "2036-01-01",
        })
        proposed = deadlines.proposals(doc, fields, NOW)
        self.assertEqual({r["key"].split(":")[0] for r in proposed}, {"renewal_date", "appointment_date"})
        self.assertEqual(next(r for r in proposed if r["key"].startswith("appointment_date"))["time"], "13:30")
        self.assertEqual(deadlines.expiry_date(fields), "2034-06-01")
        self.assertFalse(deadlines.future_date("2035-06-01", "12:00", NOW))
        self.assertTrue(deadlines.future_date("2035-06-01", "12:01", NOW))
        self.assertFalse(deadlines.future_date("2035-06-01", None, NOW))
        self.assertFalse(deadlines.future_schedule("2035-06-01", "2035-06-01T12:00:00+05:30", NOW))
        self.assertTrue(deadlines.future_schedule("2035-06-01", "2035-06-01T12:01:00+05:30", NOW))
        self.assertFalse(deadlines.future_schedule("2035-06-01", "2035-06-01T13:00:00+07:00", NOW))

    def test_context_titles_and_expiry_classes(self):
        _, doc, _, fields = self.document({"document_classification": "driving_licence", "expiry_date": "2036-06-01"})
        self.assertEqual(deadlines.proposals(doc, fields, NOW)[0]["title"], "Driving Licence Expiry")
        _, doc, _, fields = self.document({"document_classification": "bus_ticket", "journey_date": "2036-06-01", "destination": "Kannur", "departure_time": "09:30"})
        self.assertEqual(deadlines.proposals(doc, fields, NOW)[0]["title"], "Bus Journey to Kannur")
        _, doc, _, fields = self.document({"non_transport_valid_until": "2036-06-01", "transport_valid_until": "2034-06-01"})
        self.assertEqual(deadlines.expiry_date(fields), "2036-06-01")

    def test_unfamiliar_layout_with_context_and_clock(self):
        for text, expected_title, expected_time in (
            ("Community Workshop\nDate: 19 January 2036\nTime: 10:30 AM", "Workshop Reminder", "10:30"),
            ("Meeting on 19 January 2036 at 09:00", "Meeting Reminder", "09:00"),
            ("Unfamiliar form\n19 January 2036", "Upcoming Event", None),
            ("Document\n01/01/2020\n19 January 2036", "Upcoming Event", None),
        ):
            with self.subTest(text=text):
                pages = [ExtractedPage(1, text, "digital")]
                doc = {"id": str(uuid4()), "owner_user_id": OWNER, "title": "scan.pdf"}
                fields = field_rows(doc, pages, analyze_pages(pages))
                proposed = deadlines.proposals(doc, fields, NOW)
                self.assertEqual(len(proposed), 1, fields)
                self.assertEqual(proposed[0]["title"], expected_title)
                self.assertEqual(proposed[0]["date"], "2036-01-19")
                self.assertEqual(proposed[0].get("time"), expected_time)
                self.assertEqual(next(f for f in fields if f["id"] == proposed[0]["field_id"])["page_number"], 1)

    def test_future_birth_issue_and_historical_labels_are_not_fallback_events(self):
        for text in ("Date of birth: 19/01/2036\nIssue Date: 20/01/2036",
                     "Issued on\n19 January 2036", "Past meeting held on 19 January 2036",
                     "Booking date: 19 January 2036", "Report\nInvoice Date: 19/01/2036"):
            pages = [ExtractedPage(1, text, "digital")]
            doc = {"id": str(uuid4()), "owner_user_id": OWNER, "title": "scan.pdf"}
            fields = field_rows(doc, pages, analyze_pages(pages))
            self.assertEqual(deadlines.proposals(doc, fields, NOW), [], text)

    def test_edited_title_and_future_time_stay_in_single_atomic_plan(self):
        _, doc, trusted, fields = self.document({"document_classification": "other", "event_date": "2036-01-19", "event_context": "Workshop"})
        reminder = deadlines.proposals(doc, fields, NOW)[0]
        body = {"request_id": str(uuid4()), "snapshot": batch.review_token(doc, trusted, fields),
                "changes": [{"field_id": row["id"], "action": "accept", "value": row["normalized_value"]}
                            for row in fields if row["id"] in batch.routine_ids(fields)],
                "reminders": [{"id": reminder["id"], "action": "accept", "date": "2036-01-20",
                               "title": "Edited Workshop", "scheduled_at": "2036-01-20T09:30:00+05:30"}]}
        plan = batch.prepare(doc, trusted, fields, body, NOW)
        self.assertEqual(plan["reminder_changes"][0]["title"], "Edited Workshop")
        self.assertEqual(plan["reminder_changes"][0]["scheduled_at"], "2036-01-20T09:30:00+05:30")
        self.assertEqual(plan["profile_patch"], {})
        for edits in ({"date": "2035-05-31", "scheduled_at": None},
                      {"date": "2035-06-01", "scheduled_at": "2035-06-01T11:00:00+05:30"},
                      {"title": "   "}, {"title": "a" * 301}):
            with self.subTest(edits=edits), self.assertRaises(batch.BatchValidationError):
                batch.prepare(doc, trusted, fields, {**body, "reminders": [{**body["reminders"][0], **edits}]}, NOW)
        removed = batch.prepare(doc, trusted, fields, {**body, "reminders": [{"id": reminder["id"], "action": "remove"}]}, NOW)
        self.assertEqual(removed["reminder_changes"][0]["action"], "remove")
        doc["reviewed_deadlines"] = {reminder["key"]: "accept"}
        self.assertEqual(deadlines.proposals(doc, fields, NOW), [])

    def test_same_day_expiry_uses_only_future_clock_and_expired_is_not_proposal(self):
        db, doc, _, _ = self.document({"document_classification": "driving_licence", "expiry_date": "2034-01-01"})
        review = reconciliation.review_document(db, OWNER, doc["id"], now=NOW)
        self.assertEqual(review["reminder_proposals"], [])
        self.assertEqual(review["expiry_date"], "2034-01-01")
