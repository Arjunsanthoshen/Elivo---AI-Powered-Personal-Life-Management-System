"""Targeted regression tests for admit-card institution extraction."""
import unittest

from uuid import uuid4

from app.services.document_intelligence import analyze_pages, field_rows
from app.services.text_extraction import ExtractedPage


class AdmitCardInstitutionTests(unittest.TestCase):
    def test_saved_fields_keep_college_university_authority_and_centre_distinct(self):
        text = (
            "State Technical University\nADMIT CARD\n"
            "Conducting Body: National Testing Agency\n"
            "University: State Technical University\n"
            "Candidate Name: Fictional Student\n"
            "College / Institution: Example Engineering College\n"
            "Exam Centre: St. Xavier's High School\n"
        )
        page = ExtractedPage(1, text, "ocr")
        analysis = analyze_pages([page])
        rows = field_rows({"id": str(uuid4()), "owner_user_id": str(uuid4())}, [page], analysis)
        values = {row["field_name"]: row["normalized_value"] for row in rows}
        self.assertEqual(values["institution"], "Example Engineering College")
        self.assertEqual(values["university"], "State Technical University")
        self.assertEqual(values["exam_authority"], "National Testing Agency")
        self.assertEqual(values["exam_centre"], "St. Xavier's High School")

    def test_prefers_student_college_over_exam_authority_university_and_centre(self):
        text = (
            "State Technical University\n"
            "Office of the Controller of Examinations\n"
            "ADMIT CARD\n"
            "Conducting Body: National Testing Agency\n"
            "Affiliated to: State Technical University\n"
            "University: State Technical University\n"
            "Candidate Name: Fictional Student\n"
            "College / Institution: Example Engineering College\n"
            "Roll No: 2026CS042\n"
            "Exam Centre: St. Xavier's High School\n"
        )
        analysis = analyze_pages([ExtractedPage(1, text, "digital")])
        self.assertEqual(analysis.classification.effective_type, "admit_card")
        values = {f.field_name: f.normalized_value for f in analysis.fields}
        self.assertEqual(values.get("institution"), "Example Engineering College")
        self.assertEqual(values.get("exam_centre"), "St. Xavier's High School")
        self.assertEqual(values.get("university"), "State Technical University")
        self.assertEqual(values.get("exam_authority"), "National Testing Agency")
        self.assertNotIn("admit_card_university", values)
        self.assertEqual([c.field_name for c in analysis.conflicts], [])

    def test_does_not_pick_exam_authority_when_no_student_institution_exists(self):
        text = (
            "National Testing Agency\n"
            "ADMIT CARD\n"
            "Conducting Body: National Testing Agency\n"
            "Issuing Authority: Central Examination Board\n"
            "Candidate Name: Fictional Student\n"
            "Roll No: NT2026001\n"
            "Exam Centre: Springfield Public School\n"
        )
        analysis = analyze_pages([ExtractedPage(1, text, "digital")])
        self.assertEqual(analysis.classification.effective_type, "admit_card")
        values = {f.field_name: f.normalized_value for f in analysis.fields}
        self.assertNotIn("institution", values)
        self.assertEqual(values.get("exam_centre"), "Springfield Public School")

    def test_does_not_pick_multiline_exam_centre_as_institution(self):
        text = (
            "ADMIT CARD\n"
            "Exam Centre\n"
            "Riverdale Senior Secondary School\n"
            "Candidate Name: Fictional Student\n"
            "Roll No: EX9911\n"
        )
        analysis = analyze_pages([ExtractedPage(1, text, "digital")])
        self.assertEqual(analysis.classification.effective_type, "admit_card")
        values = {f.field_name: f.normalized_value for f in analysis.fields}
        self.assertNotIn("institution", values)
        self.assertEqual(values.get("exam_centre"), "Riverdale Senior Secondary School")

    def test_exam_centre_section_remaps_college_label_to_exam_centre(self):
        text = (
            "HALL TICKET\n"
            "Candidate Name: Fictional Student\n"
            "Name of the College / Institution: Greenfield Institute of Technology\n"
            "Examination Centre Details:\n"
            "College: Lakeside Model College\n"
        )
        analysis = analyze_pages([ExtractedPage(1, text, "digital")])
        self.assertEqual(analysis.classification.effective_type, "admit_card")
        values = {f.field_name: f.normalized_value for f in analysis.fields}
        self.assertEqual(values.get("institution"), "Greenfield Institute of Technology")
        self.assertEqual(values.get("exam_centre"), "Lakeside Model College")

    def test_header_fallback_prefers_college_over_university_banner(self):
        text = (
            "Example State University\n"
            "ABC College of Engineering\n"
            "HALL TICKET\n"
            "Candidate Name: Fictional Student\n"
            "Roll No: 26EC101\n"
            "Exam Date: 20-05-2027\n"
        )
        analysis = analyze_pages([ExtractedPage(1, text, "digital")])
        self.assertEqual(analysis.classification.effective_type, "admit_card")
        values = {f.field_name: f.normalized_value for f in analysis.fields}
        self.assertEqual(values.get("institution"), "ABC College of Engineering")

    def test_university_label_falls_back_when_no_college_present(self):
        text = (
            "ADMIT CARD\n"
            "Conducting Body: State Examination Cell\n"
            "University: National Open University\n"
            "Candidate Name: Fictional Student\n"
            "Roll No: NOU2026\n"
            "Exam Centre: City High School\n"
        )
        analysis = analyze_pages([ExtractedPage(1, text, "digital")])
        self.assertEqual(analysis.classification.effective_type, "admit_card")
        values = {f.field_name: f.normalized_value for f in analysis.fields}
        self.assertEqual(values.get("institution"), "National Open University")
        self.assertEqual(values.get("exam_centre"), "City High School")

    def test_ocr_admit_card_with_heading_variants_and_code(self):
        text = (
            "Department of Examinations\n"
            "EXAMINATION ADMIT CARD\n"
            "Candidate's College: 1042 - Horizon Institute of Science\n"
            "Candidate Name: Fictional Student\n"
            "Exam Venue: Central Academy Hall\n"
        )
        analysis = analyze_pages([ExtractedPage(1, text, "ocr")])
        self.assertEqual(analysis.classification.effective_type, "admit_card")
        values = {f.field_name: f.normalized_value for f in analysis.fields}
        self.assertEqual(values.get("institution"), "1042 - Horizon Institute of Science")
        self.assertEqual(values.get("exam_centre"), "Central Academy Hall")

    def test_preserves_institution_extraction_for_other_education_documents(self):
        degree = analyze_pages([ExtractedPage(
            1,
            "DEGREE CERTIFICATE\nUniversity: Fictional University\nThis is to certify that Ari Vale has been awarded Bachelor of Science",
            "digital",
        )])
        self.assertEqual(degree.classification.effective_type, "degree_certificate")
        values = {f.field_name: f.normalized_value for f in degree.fields}
        self.assertEqual(values.get("institution"), "Fictional University")


if __name__ == "__main__":
    unittest.main()
