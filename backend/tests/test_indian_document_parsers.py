"""Synthetic coverage for focused Indian identity and RC parsers."""
from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from app.services.document_intelligence import field_rows
from app.services.document_intelligence import suggested_document_filename
from app.services.document_intelligence import analyze_pages_with_fallback
from app.services.profile_reconciliation import PROFILE_FIELDS
from app.services.rule_intelligence.engine import analyze_pages
from app.services.rule_intelligence.indian_documents import parse_aadhaar, parse_vehicle_registration
from app.services.text_extraction import ExtractedPage


def values(analysis):
    return {field.field_name: field.normalized_value for field in analysis.fields}


def mrz_check(value: str) -> str:
    weights = (7, 3, 1)
    total = 0
    for index, char in enumerate(value):
        number = 0 if char == "<" else int(char) if char.isdigit() else ord(char) - 55
        total += number * weights[index % 3]
    return str(total % 10)


def synthetic_mrz(valid=True):
    first = "P<INDVALE<<MIRA<ROSE".ljust(44, "<")
    number = "Z0000001<"
    dob = "940419"
    expiry = "300419"
    personal = "12345678901234"
    second = (number + mrz_check(number) + "IND" + dob + mrz_check(dob) + "F" + expiry
              + mrz_check(expiry) + personal + mrz_check(personal))
    composite = second[:10] + second[13:20] + second[21:43]
    second += mrz_check(composite)
    if not valid:
        second = second[:9] + ("0" if second[9] != "0" else "1") + second[10:]
    return first, second


class IndianDocumentParserTests(unittest.TestCase):
    def test_aadhaar_components_masked_number_and_hindi_layout(self):
        text = (
            "GOVERNMENT OF INDIA\nAADHAAR\nनाम: Fictional Devi\nजन्म तिथि: 19/04/1993\nलिंग: महिला\n"
            "XXXX XXXX 1234\nC/O: Fictional Parent\nHouse No: 14\nStreet: Sample Road\n"
            "Landmark: Near Example Park\nLocality: Sample Nagar\nVTC: Sample City\n"
            "Sub-District: Example Taluk\nDistrict: Example District\nState: Kerala\nPIN: 682001\nPost Office: Sample PO"
        )
        analysis = analyze_pages([ExtractedPage(1, text, "ocr")])
        self.assertEqual(analysis.classification.effective_type, "aadhaar")
        actual = values(analysis)
        self.assertEqual(actual["full_name"], "Fictional Devi")
        self.assertEqual(actual["date_of_birth"], "1993-04-19")
        self.assertEqual(actual["gender"], "female")
        self.assertEqual(actual["masked_aadhaar_number"], "XXXX XXXX 1234")
        self.assertEqual(actual["care_of"], "Fictional Parent")
        self.assertEqual(actual["house"], "14")
        self.assertEqual(actual["street"], "Sample Road")
        self.assertEqual(actual["landmark"], "Near Example Park")
        self.assertEqual(actual["locality"], "Sample Nagar")
        self.assertEqual(actual["city"], "Sample City")
        self.assertEqual(actual["taluk"], "Example Taluk")
        self.assertEqual(actual["district"], "Example District")
        self.assertEqual(actual["postal_code"], "682001")
        self.assertEqual(actual["post_office"], "Sample PO")
        rows = field_rows({"id": str(uuid4()), "owner_user_id": str(uuid4())},
                          [ExtractedPage(1, text, "ocr")], analysis)
        self.assertTrue(all(row["review_status"] == "pending" for row in rows))
        self.assertIn("taluk", PROFILE_FIELDS)
        for heading in ("e-AADHAAR LETTER", "AADHAAR PVC CARD"):
            variant = analyze_pages([ExtractedPage(1, f"GOVERNMENT OF INDIA\n{heading}\nName: Fictional Devi", "digital")])
            self.assertEqual(variant.classification.effective_type, "aadhaar")

    def test_pan_spaced_number_parent_and_invalid_pan(self):
        good = analyze_pages([ExtractedPage(
            1, "INCOME TAX DEPARTMENT\nE-PAN\nA B C D E 1 2 3 4 F\nName: Fictional Sen\nParent Name: Fictional Rao\nDOB: 17/02/1987", "ocr")])
        self.assertEqual(good.classification.effective_type, "pan_card")
        self.assertEqual(values(good)["pan_number"], "ABCDE1234F")
        self.assertEqual(values(good)["father_name"], "Fictional Rao")
        bad = analyze_pages([ExtractedPage(1, "PAN CARD\nABCD01234F\nDOB: 31/02/2020", "digital")])
        self.assertNotIn("pan_number", values(bad))
        self.assertNotIn("date_of_birth", values(bad))

    def test_income_tax_department_with_spaced_or_unspaced_pan_is_supported(self):
        for number in ("ABCDE1234F", "A B C D E 1 2 3 4 F"):
            with self.subTest(number=number):
                page = ExtractedPage(1, f"INCOME TAX DEPARTMENT\n{number}\nName: Fictional Sen", "ocr")
                analysis = analyze_pages([page])
                self.assertEqual(analysis.classification.effective_type, "pan_card")
                self.assertEqual(values(analysis)["pan_number"], "ABCDE1234F")

    def test_label_parser_rejects_midword_and_delimiterless_prose(self):
        page = ExtractedPage(
            1,
            "Nameplate Fictional Person\nName is printed below the photo\n"
            "Address of the holder appears on the reverse\nAddressing details are shown separately",
            "ocr",
        )
        self.assertEqual(parse_aadhaar(page), [])

    def test_rc_label_parser_rejects_modal_and_auxiliary_prose(self):
        page = ExtractedPage(
            1,
            "Owner must carry this card at all times\nClass should not be altered\n"
            "Owner may apply online\nModel can vary by state",
            "ocr",
        )
        self.assertEqual(parse_vehicle_registration(page), [])

    def test_rc_labels_with_delimiters_still_extract(self):
        page = ExtractedPage(
            1,
            "VEHICLE REGISTRATION CERTIFICATE\nOwner Name: Test User\n"
            "Vehicle Class: LMV\nModel: Swift",
            "digital",
        )
        actual = values(analyze_pages([page]))
        self.assertEqual(actual["vehicle_owner_name"], "Test User")
        self.assertEqual(actual["vehicle_class"], "LMV")
        self.assertEqual(actual["vehicle_model"], "Swift")

    def test_driving_licence_front_back_and_metadata(self):
        pages = [
            ExtractedPage(1, "INDIAN UNION DRIVING LICENCE\nDL No: MH12 20200012345\nName: Fictional Patil\nDOB: 18/05/1990\nBlood Group: O+\nDate of Issue: 21/10/2020\nFirst Issue Date: 01/01/2010", "ocr"),
            ExtractedPage(2, "Organ Donor: YES\nGuardian: Fictional Parent\nAddress: 14 Sample Nagar, Pune\nPIN Code: 411001\nClass of Vehicle: MCWG\nMCWG 01/01/2010\nBadge No: BADGE001\nBadge Valid Until: 31/12/2030\nEmergency Contact: +91 9876543210\nValidity NT: 20/10/2040\nValidity TR: 20/10/2025", "ocr"),
        ]
        analysis = analyze_pages(pages)
        self.assertEqual(analysis.classification.effective_type, "driving_licence")
        actual = values(analysis)
        self.assertEqual(actual["driving_licence_number"], "MH1220200012345")
        self.assertEqual(actual["first_issue_date"], "2010-01-01")
        self.assertEqual(actual["non_transport_valid_until"], "2040-10-20")
        self.assertEqual(actual["transport_valid_until"], "2025-10-20")
        self.assertEqual(actual["organ_donor"], "YES")
        self.assertEqual(actual["guardian_name"], "Fictional Parent")
        self.assertEqual(actual["emergency_contact"], "+919876543210")
        self.assertEqual(actual["badge_number"], "BADGE001")
        self.assertEqual(actual["badge_valid_until"], "2030-12-31")
        self.assertEqual(actual["vehicle_class_issue_date"], "2010-01-01")

    def test_voter_old_new_labels_and_bilingual_relative(self):
        page = ExtractedPage(
            1, "ELECTION COMMISSION OF INDIA\nELECTOR PHOTO IDENTITY CARD\nEPIC No: ZZZ0000001\n"
               "निर्वाचक का नाम: Fictional Rao\nपिता का नाम: Fictional Parent\nRelationship: Father\nAge: 42\nGender: M\n"
               "Assembly Constituency: Example North\nPolling Station: Sample School", "ocr")
        analysis = analyze_pages([page])
        self.assertEqual(analysis.classification.effective_type, "voter_id")
        actual = values(analysis)
        self.assertEqual(actual["voter_id_number"], "ZZZ0000001")
        self.assertEqual(actual["full_name"], "Fictional Rao")
        self.assertEqual(actual["father_name"], "Fictional Parent")
        self.assertEqual(actual["relationship"], "Father")
        self.assertEqual(actual["age"], "42")
        self.assertEqual(actual["gender"], "male")
        self.assertEqual(actual["constituency"], "Example North")
        self.assertEqual(actual["polling_station"], "Sample School")
        old_layout = analyze_pages([ExtractedPage(
            1, "VOTER ID CARD\nVoter ID Number: ABC 1234567\nElector Name: Fictional Das", "ocr")])
        self.assertEqual(old_layout.classification.effective_type, "voter_id")
        self.assertEqual(values(old_layout)["voter_id_number"], "ABC1234567")

    def test_passport_biodata_and_checked_mrz(self):
        first, second = synthetic_mrz()
        page = ExtractedPage(1, "REPUBLIC OF INDIA\nPASSPORT\n" + first + "\n" + second, "ocr")
        analysis = analyze_pages([page])
        self.assertEqual(analysis.classification.effective_type, "passport")
        actual = values(analysis)
        self.assertEqual(actual["passport_number"], "Z0000001")
        self.assertEqual(actual["country_code"], "IND")
        self.assertEqual(actual["nationality"], "IND")
        self.assertEqual(actual["last_name"], "VALE")
        self.assertEqual(actual["first_name"], "MIRA ROSE")
        self.assertEqual(actual["date_of_birth"], "1994-04-19")
        self.assertEqual(actual["expiry_date"], "2030-04-19")
        self.assertEqual(actual["gender"], "female")
        invalid_first, invalid_second = synthetic_mrz(valid=False)
        invalid = analyze_pages([ExtractedPage(1, "PASSPORT\n" + invalid_first + "\n" + invalid_second, "digital")])
        self.assertNotIn("passport_number", values(invalid))

    def test_vehicle_registration_certificate_fields_and_classification(self):
        text = (
            "VEHICLE REGISTRATION CERTIFICATE\nRegistration Number: KL07AB1234\nOwner Name: Fictional Owner\n"
            "Registration Date: 01/02/2020\nVehicle Class: LMV\nMaker: Example Motors\nModel: Sample X\n"
            "Fuel Type: Petrol\nColour: Blue\nEngine Number: ENG123456\nChassis Number: CHS123456\n"
            "Seating Capacity: 5\nInsurance Valid Up To: 01/02/2027\nFitness Valid Up To: 01/02/2035\n"
            "Hypothecation: Example Bank"
        )
        page = ExtractedPage(1, text, "digital")
        analysis = analyze_pages([page])
        self.assertEqual(analysis.classification.effective_type, "vehicle_registration_certificate")
        actual = values(analysis)
        expected = {
            "vehicle_registration_number": "KL07AB1234", "vehicle_owner_name": "Fictional Owner",
            "registration_date": "2020-02-01", "vehicle_class": "LMV", "manufacturer": "Example Motors",
            "vehicle_model": "Sample X", "fuel_type": "Petrol", "vehicle_colour": "Blue",
            "engine_number": "ENG123456", "chassis_number": "CHS123456", "seating_capacity": "5",
            "insurance_valid_until": "2027-02-01", "fitness_valid_until": "2035-02-01",
            "hypothecation": "Example Bank",
        }
        for name, value in expected.items():
            self.assertEqual(actual[name], value)
        rows = field_rows({"id": str(uuid4()), "owner_user_id": str(uuid4())}, [page], analysis)
        self.assertTrue(all(row["review_status"] == "pending" for row in rows))
        # Registration-card evidence without a vehicle-specific marker abstains.
        ambiguous = analyze_pages([ExtractedPage(1, "REGISTRATION CERTIFICATE\nCertificate No: RC-42", "digital")])
        self.assertNotEqual(ambiguous.classification.effective_type, "vehicle_registration_certificate")
        smart_card = analyze_pages([ExtractedPage(
            1, "VEHICLE RC SMART CARD\nRegn. No: TN01AB1234\nMakers Name: Sample Auto\nChassis No: CHS555", "ocr")])
        self.assertEqual(smart_card.classification.effective_type, "vehicle_registration_certificate")
        self.assertEqual(values(smart_card)["vehicle_registration_number"], "TN01AB1234")
        self.assertEqual(values(smart_card)["manufacturer"], "Sample Auto")

    def test_supported_documents_never_route_to_groq(self):
        texts = (
            "AADHAAR CARD\nName: Fictional Devi\nDOB: 01/01/1990",
            "PAN CARD\nABCDE1234F\nName: Fictional Sen",
            "DRIVING LICENCE\nDL No: MH12 20200012345",
            "ELECTOR PHOTO IDENTITY CARD\nEPIC No: ZZZ0000001",
            "INDIAN PASSPORT\nPassport No: Z0000001",
            "VEHICLE REGISTRATION CERTIFICATE\nRegistration Number: KL07AB1234\nChassis Number: CHS123456",
            "INCOME TAX DEPARTMENT\nA B C D E 1 2 3 4 F",
            "INCOME TAX DEPARTMENT\nABCDE1234F",
        )
        enabled = SimpleNamespace(groq_extraction_enabled=True)
        with patch("app.services.document_intelligence.get_settings", return_value=enabled), \
                patch("app.services.groq_extraction.extract_document_fields_with_groq", side_effect=AssertionError("supported document used Groq")):
            for text in texts:
                with self.subTest(text=text[:24]):
                    result = analyze_pages_with_fallback([ExtractedPage(1, text, "ocr")])
                    self.assertNotEqual(result.classification.effective_type, "other")

    def test_filename_suggestions_use_type_and_non_identifier_date_only(self):
        fields = [
            {"field_name": "document_classification", "field_value": "vehicle_registration_certificate"},
            {"field_name": "registration_date", "normalized_value": "2020-02-01"},
            {"field_name": "vehicle_registration_number", "field_value": "KL07AB1234"},
        ]
        self.assertEqual(suggested_document_filename(fields), "vehicle-registration-2020.pdf")
        self.assertNotIn("KL07AB1234", suggested_document_filename(fields))
        self.assertEqual(suggested_document_filename([{"field_name": "document_classification", "field_value": "pan_card"}]), "pan-card.pdf")

    def test_aadhaar_separates_dob_care_of_and_residential_address(self):
        cases = (
            (
                "without_address_header",
                "GOVERNMENT OF INDIA\nAADHAAR\nDate of Birth/DOB: 04/01/2006\n"
                "C/O: Santhosh Kumar E N\nChaithram, Punnol",
                "Chaithram, Punnol",
            ),
            (
                "with_address_header_and_multiline",
                "GOVERNMENT OF INDIA\nAADHAAR\nAddress:\nDate of Birth/DOB: 04/01/2006\n"
                "C/O: Santhosh Kumar E N\nChaithram, Punnol\nThalassery, Kannur\nKerala - 670102",
                "Chaithram, Punnol Thalassery, Kannur Kerala - 670102",
            ),
            (
                "address_inline_care_of_then_lines",
                "GOVERNMENT OF INDIA\nAADHAAR\nDate of Birth/DOB: 04/01/2006\n"
                "Address: C/O: Santhosh Kumar E N\nChaithram, Punnol\nThalassery, Kannur\nKerala - 670102",
                "Chaithram, Punnol Thalassery, Kannur Kerala - 670102",
            ),
            (
                "address_inline_care_of_comma_separated",
                "GOVERNMENT OF INDIA\nAADHAAR\nDate of Birth / DOB: 04/01/2006\n"
                "Address: C/O: Santhosh Kumar E N, Chaithram, Punnol, 670102",
                "Chaithram, Punnol, 670102",
            ),
            (
                "care_of_inline_comma_without_address_header",
                "GOVERNMENT OF INDIA\nAADHAAR\nDOB/Date of Birth: 04/01/2006\n"
                "C/O: Santhosh Kumar E N, Chaithram, Punnol, 670102",
                "Chaithram, Punnol, 670102",
            ),
        )
        for name, text, expected_address in cases:
            with self.subTest(case=name):
                page = ExtractedPage(1, text, "ocr")
                analysis = analyze_pages([page])
                self.assertEqual(analysis.classification.effective_type, "aadhaar")
                actual = values(analysis)
                self.assertEqual(actual.get("date_of_birth"), "2006-01-04")
                self.assertEqual(actual.get("care_of"), "Santhosh Kumar E N")
                self.assertEqual(actual.get("address_line"), expected_address)
                self.assertEqual([c for c in analysis.conflicts if c.field_name == "address_line"], [])
                for leaked in ("dob", "date of birth", "04/01/2006", "c/o", "santhosh kumar"):
                    self.assertNotIn(leaked, actual["address_line"].casefold())
                rows = field_rows({"id": str(uuid4()), "owner_user_id": str(uuid4())}, [page], analysis)
                row_map = {r["field_name"]: r["normalized_value"] for r in rows}
                self.assertEqual(row_map.get("date_of_birth"), "2006-01-04")
                self.assertEqual(row_map.get("care_of"), "Santhosh Kumar E N")
                self.assertEqual(row_map.get("address_line"), expected_address)

    def test_aadhaar_address_header_with_only_dob_and_care_of_emits_no_address(self):
        text = (
            "GOVERNMENT OF INDIA\nAADHAAR\nAddress:\n"
            "Date of Birth/DOB: 04/01/2006\nC/O: Santhosh Kumar E N"
        )
        page = ExtractedPage(1, text, "ocr")
        analysis = analyze_pages([page])
        actual = values(analysis)
        self.assertEqual(actual.get("date_of_birth"), "2006-01-04")
        self.assertEqual(actual.get("care_of"), "Santhosh Kumar E N")
        self.assertNotIn("address_line", actual)
        rows = field_rows({"id": str(uuid4()), "owner_user_id": str(uuid4())}, [page], analysis)
        row_names = {r["field_name"] for r in rows}
        self.assertNotIn("address_line", row_names)

    def test_aadhaar_address_stops_before_embedded_dob_or_care_of(self):
        text = (
            "GOVERNMENT OF INDIA\nAADHAAR\nAddress:\n"
            "Chaithram, Punnol\nC/O: Santhosh Kumar E N\nThalassery, Kannur"
        )
        page = ExtractedPage(1, text, "ocr")
        analysis = analyze_pages([page])
        actual = values(analysis)
        self.assertEqual(actual.get("care_of"), "Santhosh Kumar E N")
        self.assertEqual(actual.get("address_line"), "Chaithram, Punnol")
        for leaked in ("c/o", "santhosh kumar"):
            self.assertNotIn(leaked, actual["address_line"].casefold())

    def test_location_fields_strip_trailing_commas_and_preserve_address_commas(self):
        cases = (
            (
                "aadhaar",
                "GOVERNMENT OF INDIA\nAADHAAR\n"
                "C/O: Santhosh Kumar E N, Chaithram, Punnol, \n"
                "Locality: Punnol, \nLandmark: Near Park,\n"
                "VTC: Thalassery, \nSub-District: Thalassery , \n"
                "District: Kannur,\nState: Kerala , , \n"
                "Country: India,\nPost Office: Punnol, \nPIN: 670102",
                {
                    "address_line": "Chaithram, Punnol",
                    "locality": "Punnol",
                    "landmark": "Near Park",
                    "city": "Thalassery",
                    "taluk": "Thalassery",
                    "district": "Kannur",
                    "state": "Kerala",
                    "country": "India",
                    "post_office": "Punnol",
                },
            ),
            (
                "voter_id",
                "ELECTOR PHOTO IDENTITY CARD\nEPIC No: ZZZ0000001\n"
                "Name: Fictional Rao\nConstituency: Example North, \n"
                "Polling Station: Example School,\n"
                "Address: 12 Sample Road, Punnol, Kannur,",
                {
                    "constituency": "Example North",
                    "polling_station": "Example School",
                    "address_line": "12 Sample Road, Punnol, Kannur",
                },
            ),
            (
                "passport",
                "REPUBLIC OF INDIA\nPASSPORT\nPassport No: Z0000001\n"
                "Place of Birth: Kannur, \nPlace of Issue: Kozhikode,\n"
                "Address: 10 Hill View, Thalassery,",
                {
                    "place_of_birth": "Kannur",
                    "place_of_issue": "Kozhikode",
                    "address_line": "10 Hill View, Thalassery",
                },
            ),
            (
                "driving_licence",
                "DRIVING LICENCE\nDL No: MH12 20200012345\n"
                "Address: 14 Sample Nagar, Pune, \nCity: Pune,\nState: Maharashtra ,",
                {
                    "address_line": "14 Sample Nagar, Pune",
                    "city": "Pune",
                    "state": "Maharashtra",
                },
            ),
            (
                "travel_ticket",
                "BUS TICKET\nTicket Number: TKT-101\n"
                "From: Kannur, \nTo: Ernakulam,\n"
                "Boarding Point: Kozhikode, \nDropping Point: Aluva,",
                {
                    "journey_origin": "Kannur",
                    "destination": "Ernakulam",
                    "boarding_point": "Kozhikode",
                    "dropping_point": "Aluva",
                },
            ),
            (
                "tax_invoice",
                "TAX INVOICE\nInvoice Number: GST-001\nPlace of Supply: Maharashtra, \nTotal Amount: INR 100",
                {"place_of_supply": "Maharashtra"},
            ),
            (
                "bank_passbook",
                "BANK PASSBOOK\nAccount Number: 000000123456\nIFSC: EXAM0123456\nBranch: Pune, ",
                {"branch": "Pune"},
            ),
        )
        for doc_name, text, expected in cases:
            with self.subTest(doc=doc_name):
                page = ExtractedPage(1, text, "ocr")
                analysis = analyze_pages([page])
                field_map = {f.field_name: f for f in analysis.fields}
                for key, value in expected.items():
                    self.assertEqual(field_map[key].field_value, value)
                    self.assertEqual(field_map[key].normalized_value, value)
                    self.assertFalse(field_map[key].field_value.endswith((",", ";", ":", "|", " ", "，", "、")))
                rows = field_rows({"id": str(uuid4()), "owner_user_id": str(uuid4())}, [page], analysis)
                row_map = {r["field_name"]: r["field_value"] for r in rows}
                for key, value in expected.items():
                    self.assertEqual(row_map.get(key), value)

    def test_punctuation_only_location_value_is_rejected(self):
        page = ExtractedPage(1, "GOVERNMENT OF INDIA\nAADHAAR\nState: , \nDistrict: ;\nCity: Thalassery,", "ocr")
        analysis = analyze_pages([page])
        actual = values(analysis)
        self.assertNotIn("state", actual)
        self.assertNotIn("district", actual)
        self.assertEqual(actual.get("city"), "Thalassery")

    def test_groq_fallback_strips_trailing_commas_from_location_fields(self):
        page = ExtractedPage(1, "COMMUNITY PASS\nCity: Thalassery, \nState: Kerala,", "ocr")
        enabled = SimpleNamespace(groq_extraction_enabled=True)
        fake_result = SimpleNamespace(fields=[
            SimpleNamespace(field_name="city", field_value="Thalassery, ", confidence_score=0.9),
            SimpleNamespace(field_name="state", field_value="Kerala,", confidence_score=0.9),
        ])
        with patch("app.services.document_intelligence.get_settings", return_value=enabled), \
                patch("app.services.groq_extraction.extract_document_fields_with_groq", return_value=fake_result):
            analysis = analyze_pages_with_fallback([page])
        field_map = {f.field_name: f for f in analysis.fields}
        self.assertEqual(field_map["city"].field_value, "Thalassery")
        self.assertEqual(field_map["city"].normalized_value, "Thalassery")
        self.assertEqual(field_map["state"].field_value, "Kerala")
        self.assertEqual(field_map["state"].normalized_value, "Kerala")


if __name__ == "__main__":
    unittest.main()
