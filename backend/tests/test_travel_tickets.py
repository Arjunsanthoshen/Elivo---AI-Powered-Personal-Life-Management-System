"""Synthetic ticket regression coverage, including older incorrect proposals."""
import unittest
from uuid import uuid4
from app.services.document_intelligence import analyze_pages, field_rows, is_travel_document
from app.services.document_deadlines import proposals, valid_schedule
from app.services.document_review_batch import prepare, BatchValidationError, review_token, routine_ids
from app.services import profile_reconciliation as reconciliation
from app.services.text_extraction import ExtractedPage
from test_profile_reconciliation import Database, OWNER
from app.services.document_categories import category_for_classification


class TravelTickets(unittest.TestCase):
    def test_ticket_types_and_grounded_journey_fields(self):
        fixtures = [
            ("bus_ticket", "BUS TICKET\nBooking ID: RB123456\nJourney Date: 28/12/2026\nDeparture Time: 10:45 PM\nFrom: Bengaluru\nBoarding Point: Bengaluru Majestic\nTo: Chennai Koyambedu\nDropping Point: Fictional Stop\nPIN: 123456\nPassenger Name: Fictional Person",
             "2026-12-28", "22:45", "Bengaluru Majestic", "Chennai Koyambedu", "RB123456"),
            ("train_ticket", "Electronic Reservation Slip\nTrain No: 12627\nPNR: 1234567890\nDate of Journey: 29-12-2026\nDeparture at: 14:20\nBoarding Station: Bengaluru City\nTo Station: New Delhi\nTicket No: 111222333",
             "2026-12-29", "14:20", "Bengaluru City", "New Delhi", "1234567890"),
            ("flight_ticket", "Flight itinerary\nFlight No: XX123\nBooking Reference: ABCDEF\nDeparture: 30 Dec 2026 08:45\nFrom: BLR Bengaluru\nTo: DEL New Delhi\nEmail: fictional@example.test\nTicket Number: 555444333",
             "2026-12-30", "08:45", "BLR Bengaluru", "DEL New Delhi", "ABCDEF"),
        ]
        for kind, text, day, time, boarding, destination, ref in fixtures:
            with self.subTest(kind=kind):
                pages = [ExtractedPage(1, text, "digital")]
                analysis = analyze_pages(pages)
                self.assertEqual(analysis.classification.effective_type, kind)
                doc = {"id": str(uuid4()), "owner_user_id": OWNER, "title": "Synthetic Ticket"}
                fields = field_rows(doc, pages, analysis)
                values = {f["field_name"]: f["normalized_value"] for f in fields}
                for key, value in {"journey_date": day, "departure_time": time, "boarding_point": boarding,
                                   "destination": destination, "booking_reference": ref}.items():
                    self.assertEqual(values[key], value)
                self.assertNotIn("postal_code", values)
                self.assertNotIn("full_name", values)
                self.assertNotIn("email", values)
                self.assertTrue(is_travel_document(fields))
                parent = next(f for f in fields if f["field_name"] == "document_parent_classification")
                self.assertEqual(category_for_classification(parent), "Other")
                reminder = proposals(doc, fields)[0]
                self.assertEqual((reminder["date"], reminder["time"]), (day, time))
                self.assertIn(destination, reminder["title"])

    def test_unfamiliar_layout_and_negative_event(self):
        page = ExtractedPage(1, "IRCTC\nTrain Number: 12345\nPNR No: 9876543210\nJourney Date   Departure Time\n31.12.2026   06:15\nFrom\nFictional Central\nTo\nFictional East", "ocr")
        a = analyze_pages([page])
        self.assertEqual(a.classification.effective_type, "train_ticket")
        fields = {f.field_name: f.normalized_value for f in a.fields}
        self.assertEqual(fields["journey_date"], "2026-12-31")
        self.assertEqual(fields["departure_time"], "06:15")
        self.assertEqual(fields["boarding_point"], "Fictional Central")
        negative = analyze_pages([ExtractedPage(1, "Concert E-ticket\nBooking ID: ABC123\nSeat No: A12", "digital")])
        self.assertNotEqual(negative.classification.document_type, "travel_ticket")

    def test_journey_reminder_plan_and_old_personal_fields(self):
        db = Database()
        doc_id = db.document({"document_classification": "flight_ticket", "journey_date": "2035-01-01", "departure_time": "08:45",
                              "postal_code": "123456", "full_name": "Another Passenger"})
        doc, trusted, fields = reconciliation.document_review(db, OWNER, doc_id)
        review = reconciliation.review_document(db, OWNER, doc_id)
        self.assertEqual(review["suggestions"], [])
        eligible = set(routine_ids(fields))
        self.assertTrue(all(f["field_name"] not in {"postal_code", "full_name"} for f in fields if f["id"] in eligible))
        reminder = review["reminder_proposals"][0]
        body = {"request_id": str(uuid4()), "snapshot": review_token(doc, trusted, fields),
                "changes": [{"field_id": f["id"], "action": "accept", "value": f["normalized_value"]} for f in fields if f["id"] in eligible],
                "reminders": [{"id": reminder["id"], "action": "accept", "date": "2035-01-01", "scheduled_at": "2035-01-01T08:45:00+05:30"}]}
        plan = prepare(doc, trusted, fields, body)
        self.assertEqual(plan["profile_patch"], {})
        self.assertEqual(plan["item_changes"], [])
        self.assertEqual(plan["reminder_changes"][0]["scheduled_at"], body["reminders"][0]["scheduled_at"])
        for bad in (None, "2035-01-02T08:45:00+05:30", "2035-01-01T25:45:00+05:30"):
            body["reminders"][0]["scheduled_at"] = bad
            with self.assertRaises(BatchValidationError):
                prepare(doc, trusted, fields, body)
        self.assertFalse(valid_schedule("2035-01-01T08:45:00+19:00", "2035-01-01"))

    def test_reprocessing_removes_only_machine_generated_wrong_profile_fields(self):
        from test_document_reprocessing import MemoryFields, old_field, fields_for, DOC
        from app.services.document_intelligence import save_fields
        wrong = old_field("postal_code", "123456", "123456")
        verified = old_field("full_name", "Previously Accepted", "Previously Accepted", "verified")
        database = MemoryFields([wrong, verified])
        result = save_fields(database, DOC, fields_for("BUS TICKET\nBooking ID: TEST1234\nJourney Date: 31/12/2035\nDeparture Time: 08:00\nPIN: 123456"))
        by_name = {f["field_name"]: f for f in result}
        self.assertNotIn("postal_code", by_name)
        self.assertEqual(by_name["full_name"], verified)
        self.assertEqual(by_name["document_classification"]["field_value"], "bus_ticket")

    def test_bus_ticket_variants_route_and_combined_date_time_boarding(self):
        text = (
            "SYNTHETIC BUS TICKET CONFIRMATION\n"
            "Ticket No: BUS987654\n"
            "Route: Mysuru -> Hyderabad\n"
            "Date of Journey: 28-12-2035, 10:30 PM IST\n"
            "Boarding: Suburban Bus Stand, 10:00 PM\n"
            "Dropping: Jubilee Bus Station\n"
        )
        analysis = analyze_pages([ExtractedPage(1, text, "digital")])
        self.assertEqual(analysis.classification.effective_type, "bus_ticket")
        values = {f.field_name: f.normalized_value for f in analysis.fields}
        self.assertEqual(values["ticket_number"], "BUS987654")
        self.assertEqual(values["journey_date"], "2035-12-28")
        self.assertEqual(values["departure_time"], "22:30")
        self.assertEqual(values["journey_origin"], "Mysuru")
        self.assertEqual(values["destination"], "Hyderabad")
        self.assertEqual(values["boarding_point"], "Suburban Bus Stand")
        self.assertEqual(values["boarding_time"], "22:00")
        self.assertEqual(values["dropping_point"], "Jubilee Bus Station")

    def test_bus_ticket_inline_prefix_and_plain_date_time(self):
        text = (
            "Bus E-Ticket Receipt\n"
            "AC Sleeper   Ticket Number: TKT456789\n"
            "Date: 30/12/2035\n"
            "Time: 06:45 AM\n"
            "Origin: Pune\n"
            "Destination: Goa\n"
            "Pickup: Wakad Bridge\n"
        )
        analysis = analyze_pages([ExtractedPage(1, text, "digital")])
        self.assertEqual(analysis.classification.effective_type, "bus_ticket")
        values = {f.field_name: f.normalized_value for f in analysis.fields}
        self.assertEqual(values["ticket_number"], "TKT456789")
        self.assertEqual(values["journey_date"], "2035-12-30")
        self.assertEqual(values["departure_time"], "06:45")
        self.assertEqual(values["journey_origin"], "Pune")
        self.assertEqual(values["destination"], "Goa")
        self.assertEqual(values["boarding_point"], "Wakad Bridge")

    def test_admit_card_recognises_institution_header_and_alias(self):
        header_doc = analyze_pages([ExtractedPage(
            1,
            "Sample Institute of Technology\nADMIT CARD\nCandidate Name: Fictional Student\nRoll No: 2026CS01\nExam Date: 15-05-2027",
            "digital",
        )])
        self.assertEqual(header_doc.classification.effective_type, "admit_card")
        header_fields = {f.field_name: f.normalized_value for f in header_doc.fields}
        self.assertEqual(header_fields["institution"], "Sample Institute of Technology")

        alias_doc = analyze_pages([ExtractedPage(
            1,
            "HALL TICKET\nName of the College: Example Engineering College\nCandidate Name: Fictional Student\nExam Centre: Hall B",
            "digital",
        )])
        self.assertEqual(alias_doc.classification.effective_type, "admit_card")
        alias_fields = {f.field_name: f.normalized_value for f in alias_doc.fields}
        self.assertEqual(alias_fields["institution"], "Example Engineering College")

    def test_bus_ticket_weekday_abbreviated_month_generates_journey_reminder(self):
        from datetime import datetime, timezone
        now = datetime(2026, 12, 24, 10, 0, tzinfo=timezone.utc)
        for label_lines in (
            "Journey Date: Wed 30 DEC 2026\nDeparture Time: 10:30 PM",
            "Journey Date: Wed 30 DEC 2026, 10:30 PM",
            "Departure: Wed, 30 Dec 2026 22:30",
        ):
            with self.subTest(label_lines=label_lines):
                text = f"BUS TICKET\nBooking ID: RB998877\n{label_lines}\nFrom: Bengaluru\nTo: Chennai"
                pages = [ExtractedPage(1, text, "digital")]
                analysis = analyze_pages(pages)
                self.assertEqual(analysis.classification.effective_type, "bus_ticket")
                doc = {"id": str(uuid4()), "owner_user_id": OWNER, "title": "Bus Ticket"}
                fields = field_rows(doc, pages, analysis)
                by_name = {f["field_name"]: f for f in fields}
                self.assertEqual(by_name["journey_date"]["normalized_value"], "2026-12-30")
                self.assertEqual(by_name["departure_time"]["normalized_value"], "22:30")
                reminders = proposals(doc, fields, now)
                self.assertEqual(len(reminders), 1)
                self.assertEqual(reminders[0]["date"], "2026-12-30")
                self.assertEqual(reminders[0]["time"], "22:30")
                self.assertIn("Chennai", reminders[0]["title"])

    def test_saved_ocr_fields_feed_journey_reminder_and_reprocessing_is_stable(self):
        from datetime import datetime, timezone
        from app.services.document_intelligence import save_fields
        from test_document_reprocessing import MemoryFields

        text = ("BUS TICKET\nBooking ID: RB998877\nJourney Date: Wed 30 DEC 2026\n"
                "Departure Time: 10:30 PM\nFrom: Bengaluru\nTo: Chennai")
        pages = [ExtractedPage(1, text, "ocr")]
        analysis = analyze_pages(pages)
        doc = {"id": str(uuid4()), "owner_user_id": OWNER, "title": "Bus Ticket"}
        fresh = field_rows(doc, pages, analysis)
        database = MemoryFields([])
        first = save_fields(database, doc, fresh)
        second = save_fields(database, doc, fresh)
        self.assertEqual(len([row for row in first if row["field_name"] == "journey_date"]), 1)
        self.assertEqual(len([row for row in second if row["field_name"] == "journey_date"]), 1)
        by_name = {row["field_name"]: row for row in second}
        saved = proposals(doc, second, datetime(2026, 12, 24, 10, 0, tzinfo=timezone.utc))
        self.assertEqual(by_name["journey_date"]["normalized_value"], "2026-12-30")
        self.assertEqual(by_name["departure_time"]["normalized_value"], "22:30")
        self.assertEqual((saved[0]["date"], saved[0]["time"]), ("2026-12-30", "22:30"))
