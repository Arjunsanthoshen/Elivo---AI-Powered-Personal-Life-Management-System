"""Opt-in end-to-end rule-based test with fictional text and disposable Supabase users."""
import asyncio
import os
from uuid import uuid4
from unittest.mock import patch

import httpx
import pymupdf

from app.main import app
from live_document_extraction import create_account, upload, cleanup


def invoice():
    with pymupdf.open() as pdf:
        page = pdf.new_page()
        page.insert_text((50, 50), "SYNTHETIC TAX INVOICE\nVendor: Fictional Test Company\nInvoice Number: SYN-TEST-001\nInvoice Date: 2030-01-15\nTotal Amount: 42.00 USD", fontsize=14)
        page = pdf.new_page()
        page.insert_text((50, 50), "SYNTHETIC INVOICE CONTINUED\nDue Date: 2030-02-15\nReference Number: TEST-REF-02", fontsize=14)
        return pdf.tobytes()


def certificate():
    with pymupdf.open() as pdf:
        page = pdf.new_page()
        page.insert_text((50, 50), "DEGREE CERTIFICATE\nInstitution: Fictional Example Academy\nDegree: Diploma in Imaginary Studies\nGraduation Date: 2031-06-30", fontsize=14)
        return pdf.tobytes()


def health_report():
    with pymupdf.open() as pdf:
        page = pdf.new_page()
        page.insert_text((50, 50), "PATHOLOGY REPORT\nReport No: LAB-001\nPatient Name: Fictional Person\nPatient ID: EX-001\nHemoglobin: 12.5 g/dL\nHbA1c: 5.3 %", fontsize=14)
        return pdf.tobytes()


def driving_licence():
    with pymupdf.open() as pdf:
        page = pdf.new_page()
        page.insert_text((50, 50), "INDIAN UNION DRIVING LICENCE\nLicence Number: MH12 20200012345\nFull Name: Fictional Person\nDOB: 19/11/1990\nClass of Vehicle: LMV", fontsize=14)
        return pdf.tobytes()


async def run():
    fixture = invoice()
    education_fixture = certificate()
    a, b = create_account(), create_account()
    doc, _ = upload(a, fixture, "application/pdf")
    education_doc, _ = upload(b, education_fixture, "application/pdf")
    health_doc, _ = upload(b, health_report(), "application/pdf")
    licence_doc, _ = upload(a, driving_licence(), "application/pdf")
    verified_id = str(uuid4())
    existing = {"id": verified_id, "document_id": doc["id"], "owner_user_id": a["id"],
                "field_name": "vendor", "field_value": "Previously verified fictional vendor",
                "normalized_value": "Previously verified fictional vendor", "review_status": "verified", "page_number": 1}
    a["client"].table("document_fields").insert(existing).execute()
    url = f"/api/documents/{doc['id']}"
    headers = lambda account: {"Authorization": "Bearer " + account["token"]}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as api:
        assert (await api.post(url + "/analyze", headers=headers(b))).status_code == 404
        assert (await api.post(url + "/analyze", headers=headers(a))).status_code == 409
        assert (await api.post(url + "/extract", headers=headers(a))).status_code == 200
        result = await api.post(url + "/analyze", headers=headers(a))
        assert result.status_code == 200, f"rule-based route returned HTTP {result.status_code}: {result.json().get('detail')}"
        fields = result.json()["fields"]
        names = {f["field_name"]: f for f in fields}
        assert len(names) == len(fields)
        assert names["document_classification"]["field_value"] == "tax_invoice"
        assert names["document_parent_classification"]["field_value"] == "invoice"
        assert names["document_subtype"]["field_value"] == "tax_invoice"
        assert names["invoice_number"]["field_value"] == "SYN-TEST-001"
        assert names["due_date"]["field_value"] == "2030-02-15" and names["due_date"]["page_number"] == 2
        assert names["vendor"]["id"] == verified_id and names["vendor"]["review_status"] == "verified"
        assert names["vendor"]["field_value"] == existing["field_value"]
        for field in fields:
            if field["id"] != verified_id:
                assert field["review_status"] == "pending" and field["page_number"] in (1, 2)
                assert 0 <= field["confidence_score"] <= 1 and field["normalized_value"] is not None
        assert (await api.post(url + "/analyze", headers=headers(a))).json()["fields"] == fields
        assert (await api.post(url + "/analyze", headers=headers(b))).status_code == 404
        assert b["client"].table("document_fields").select("id").eq("document_id", doc["id"]).execute().data == []
        assert a["client"].table("documents").select("processing_status").eq("id", doc["id"]).single().execute().data["processing_status"] == "completed"
        print(f"PASS live rule-based invoice classification, {len(fields)} saved fields, page citations, verified value preserved, repeat/id isolation", flush=True)
        education_url = f"/api/documents/{education_doc['id']}"
        assert (await api.post(education_url + "/extract", headers=headers(b))).status_code == 200
        result = await api.post(education_url + "/analyze", headers=headers(b))
        assert result.status_code == 200, f"Education rule-based route returned HTTP {result.status_code}"
        names = {f["field_name"]: f for f in result.json()["fields"]}
        assert names["document_classification"]["field_value"] == "degree_certificate"
        assert names["document_parent_classification"]["field_value"] == "education_certificate"
        assert names["document_subtype"]["field_value"] == "degree_certificate"
        assert names["institution"]["field_value"] == "Fictional Example Academy"
        assert names["degree"]["field_value"] == "Diploma in Imaginary Studies"
        assert all(f["page_number"] == 1 and f["review_status"] == "pending" for f in names.values())
        print(f"PASS live rule-based education classification, {len(names)} saved pending page-1 fields", flush=True)
        health_url = f"/api/documents/{health_doc['id']}"
        assert (await api.post(health_url + "/extract", headers=headers(b))).status_code == 200
        result = await api.post(health_url + "/analyze", headers=headers(b))
        assert result.status_code == 200, result.status_code
        names = {f["field_name"]: f for f in result.json()["fields"]}
        assert names["document_classification"]["field_value"] == "lab_report"
        assert names["document_parent_classification"]["field_value"] == "medical_report"
        assert names["document_subtype"]["field_value"] == "lab_report"
        assert names["lab_report_number"]["normalized_value"] == "LAB-001"
        assert names["lab_result:hemoglobin"]["normalized_value"] == "12.5 g/dL"
        assert names["lab_result:hba1c"]["normalized_value"] == "5.3 %"
        assert names["lab_result:hemoglobin"]["id"] != names["lab_result:hba1c"]["id"]
        assert all(0 <= f["confidence_score"] <= 1 and f["page_number"] == 1 for f in names.values())
        print("PASS medical report qualified lab results, normalized values, confidence and pages", flush=True)
        licence_url = f"/api/documents/{licence_doc['id']}"
        assert (await api.post(licence_url + "/extract", headers=headers(a))).status_code == 200
        legacy_id = str(uuid4())
        legacy_number = {"id": legacy_id, "document_id": licence_doc["id"], "owner_user_id": a["id"],
                         "field_name": "document_number", "field_value": "MH12 20200012345",
                         "normalized_value": "USER-REVIEWED-001", "review_status": "verified", "page_number": 1}
        legacy_classification = {**legacy_number, "id": str(uuid4()), "field_name": "document_classification",
                                 "field_value": "identity_document", "normalized_value": "identity_document",
                                 "review_status": "pending"}
        a["client"].table("document_fields").insert([legacy_classification, legacy_number]).execute()
        assert (await api.get(licence_url + "/processing", headers=headers(a))).json()["stage"] == "text_ready"
        result = await api.post(licence_url + "/analyze", headers=headers(a))
        assert result.status_code == 200, result.status_code
        names = {f["field_name"]: f for f in result.json()["fields"]}
        assert names["document_classification"]["field_value"] == "driving_licence"
        assert names["document_parent_classification"]["field_value"] == "identity_document"
        assert names["document_subtype"]["normalized_value"] == "driving_licence"
        assert names["driving_licence_number"]["normalized_value"] == "USER-REVIEWED-001"
        assert names["driving_licence_number"]["id"] == legacy_id
        assert names["driving_licence_number"]["review_status"] == "verified"
        assert "document_analysis_version" not in names
        refreshed = await api.post(licence_url + "/analyze?reprocess=true", headers=headers(a))
        assert refreshed.status_code == 200, refreshed.status_code
        assert refreshed.json()["fields"] == result.json()["fields"]
        assert names["full_name"]["normalized_value"] == "Fictional Person"
        assert "document_number" not in names
        assert (await api.post(licence_url + "/analyze", headers=headers(a))).json()["fields"] == result.json()["fields"]
        assert (await api.post(licence_url + "/analyze", headers=headers(b))).status_code == 404
        print("PASS Indian driving licence subtype and canonical identifier saved with owner isolation", flush=True)


if __name__ == "__main__":
    assert os.environ.get("ELIVO_LIVE_INTELLIGENCE_TEST") == "1", "Explicit opt-in required"
    try:
        with patch("google.genai.Client", side_effect=AssertionError("No external AI")) as gemini:
            asyncio.run(run())
            gemini.assert_not_called()
    finally:
        cleanup()
