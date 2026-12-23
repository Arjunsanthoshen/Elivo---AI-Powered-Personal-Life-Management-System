"""Grounded filename hints, safe travel locations, and trusted-match regressions."""
import unittest
from uuid import uuid4
from unittest.mock import Mock

from app.services.document_intelligence import analyze_pages, field_rows, save_fields
from app.services.document_extraction import save_extracted_pages, load_analysis_source
from app.services.document_deadlines import proposals
from app.services import profile_reconciliation as reconciliation
from app.services import document_review_batch as batch
from app.services.text_extraction import ExtractedPage
from test_profile_reconciliation import Database, OWNER, FAMILY
from test_document_reprocessing import MemoryFields, old_field, fields_for, DOC


class AndroidVaultRegressions(unittest.TestCase):
    def test_admit_card_content_and_filename_support_without_override(self):
        page = ExtractedPage(1, "EXAMINATION ADMIT CARD\nCandidate Name: Fictional Person\nExam Name: Fictional Entrance Test\nRoll No: 123456\nExam Date: 21/01/2035", "digital")
        analysis = analyze_pages([page])
        self.assertEqual(analysis.classification.effective_type, "admit_card")
        self.assertEqual(analysis.classification.document_type, "education_certificate")
        self.assertIn("exam_name", {f.field_name for f in analysis.fields})
        partial = ExtractedPage(1, "Candidate Name: Fictional Person\nDOB: 21/01/2000", "ocr")
        hinted = analyze_pages([partial], filename="Entrance_AdmitCard2035.pdf")
        self.assertEqual(hinted.classification.effective_type, "admit_card")
        self.assertTrue(all(s.evidence in partial.text for s in hinted.classification.subtype_sources))
        self.assertNotEqual(analyze_pages([ExtractedPage(1, "Just a note", "digital")], filename="admit_card.pdf").classification.effective_type, "admit_card")
        licence = ExtractedPage(1, "DRIVING LICENCE\nLicence Number: MH1220200012345", "digital")
        self.assertEqual(analyze_pages([licence], filename="admit_card.pdf").classification.effective_type, "driving_licence")

    def test_filename_survives_title_edit_and_reprocessing(self):
        client = Mock()
        doc = {**DOC, "title": "Admit Card.pdf", "file_size_bytes": 42, "mime_type": "application/pdf"}
        pages = [ExtractedPage(1, "Candidate Name: Fictional Person", "digital")]
        bucket = client.storage.from_.return_value
        save_extracted_pages(client, doc, pages)
        bucket.download.return_value = bucket.upload.call_args.args[1]
        renamed = {**doc, "title": "My edited title"}
        loaded, original = load_analysis_source(client, renamed)
        self.assertEqual(loaded, pages)
        self.assertEqual(original, "Admit Card.pdf")
        save_extracted_pages(client, renamed, pages, original_filename=original)
        bucket.download.return_value = bucket.upload.call_args.args[1]
        self.assertEqual(load_analysis_source(client, renamed)[1], "Admit Card.pdf")

    def test_travel_disclaimers_and_repeated_locations_are_removed(self):
        page = ExtractedPage(1, "BUS TICKET\nBooking ID: BUS12345\nBoarding Point:\nFree travel is allowed only for eligible passengers\nFrom: Kannur\nTo: Kochi\nJourney Date: 20/01/2035", "digital")
        analysis = analyze_pages([page])
        values = {f.field_name: f.normalized_value for f in analysis.fields}
        self.assertEqual(values["boarding_point"], "Kannur")
        self.assertEqual(values["destination"], "Kochi")
        self.assertNotIn("journey_origin", values)
        duplicate = analyze_pages([ExtractedPage(1, "BUS TICKET\nFrom: Kannur\nBoarding Point: KANNUR\nDestination: Kochi", "digital")])
        self.assertNotIn("journey_origin", {f.field_name for f in duplicate.fields})
        negative = fields_for("BUS TICKET\nBoarding Point: Free travel is allowed only for passengers\nDestination: Valid only for selected tickets\nJourney Date: 20/01/2035")
        database = MemoryFields([old_field("boarding_point", "Free travel is allowed only", "Free travel is allowed only")])
        saved = save_fields(database, DOC, negative)
        self.assertNotIn("boarding_point", {f["field_name"] for f in saved})
        self.assertNotIn("destination", {f["field_name"] for f in saved})
        self.assertEqual(proposals({**DOC, "title": "bus.pdf"}, saved)[0]["title"], "Bus Journey")

    def test_matching_legacy_records_and_verified_raw_values(self):
        db = Database()
        doc = db.document({"full_name": "Fictional Person", "pan_number": "ABCDE1234F", "city": "Pune"})
        db.tables["profile_items"].append({"id": str(uuid4()), "owner_user_id": OWNER, "category": reconciliation.CURRENT_CATEGORY,
                                           "label": "pan_number", "value": "ABCDE1234F", "organization": None, "is_verified": True, "source_document_id": None})
        for row in db.tables["document_fields"]:
            row["review_status"] = "verified"
            if row["field_name"] == "full_name":
                row["normalized_value"] = None
        results = reconciliation.review_document(db, OWNER, doc)
        self.assertEqual({p["state"] for p in results["suggestions"]}, {"matching"})
        # Distinct family ownership still applies.
        family_doc = db.document({"pan_number": "ABCDE1234F"}, family=FAMILY)
        self.assertEqual(reconciliation.review_document(db, OWNER, family_doc)["suggestions"][0]["state"], "new")

    def test_previously_accepted_residential_value_matches_primary_address(self):
        db = Database()
        db.tables["profiles"][0]["address_line"] = "10 Example Road"
        doc = db.document({"address_line": "10 Example Road", "permanent_address": "10, Example Road"})
        result = reconciliation.review_document(db, OWNER, doc)
        self.assertEqual({p["state"] for p in result["suggestions"]}, {"matching"})
        self.assertEqual({p["profile_field"] for p in result["suggestions"]}, {"address_line"})

    def test_reminder_title_edit_does_not_change_document_title(self):
        db = Database()
        identifier = db.document({"document_classification": "bus_ticket", "journey_date": "2035-01-01"})
        doc, trusted, fields = reconciliation.document_review(db, OWNER, identifier)
        offer = proposals(doc, fields)[0]
        body = {"request_id": str(uuid4()), "snapshot": batch.review_token(doc, trusted, fields), "title": "Fictional Bus Ticket",
                "changes": [{"field_id": f["id"], "action": "accept", "value": f["normalized_value"]} for f in fields if f["id"] in batch.routine_ids(fields)],
                "reminders": [{"id": offer["id"], "action": "accept", "date": "2035-01-01", "title": "Remember the Bus"}]}
        plan = batch.prepare(doc, trusted, fields, body)
        self.assertEqual(plan["title"], "Fictional Bus Ticket")
        self.assertEqual(plan["reminder_changes"][0]["title"], "Remember the Bus")
