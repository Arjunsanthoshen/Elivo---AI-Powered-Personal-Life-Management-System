"""Opt-in end-to-end Gemini test with fictional text and disposable Supabase users."""
import asyncio
import os
from uuid import uuid4

import httpx
import pymupdf

from app.main import app
from app.services.document_intelligence import synthetic_digest
from app.services.text_extraction import extract_pages
from live_document_extraction import create_account, upload, cleanup, settings


def invoice():
    with pymupdf.open() as pdf:
        page = pdf.new_page()
        page.insert_text((50, 50), "SYNTHETIC INVOICE\nVendor: Fictional Test Company\nInvoice Number: SYN-TEST-001\nInvoice Date: 2030-01-15\nTotal Amount: 42.00 USD", fontsize=14)
        page = pdf.new_page()
        page.insert_text((50, 50), "SYNTHETIC INVOICE CONTINUED\nDue Date: 2030-02-15\nReference Number: TEST-REF-02", fontsize=14)
        return pdf.tobytes()


def certificate():
    with pymupdf.open() as pdf:
        page = pdf.new_page()
        page.insert_text((50, 50), "SYNTHETIC EDUCATION CERTIFICATE\nInstitution: Fictional Example Academy\nDegree: Diploma in Imaginary Studies\nGraduation Date: 2031-06-30", fontsize=14)
        return pdf.tobytes()


async def run():
    fixture = invoice()
    pages = extract_pages(fixture, "application/pdf")
    settings.document_gemini_mode = "synthetic"
    education_fixture = certificate()
    education_pages = extract_pages(education_fixture, "application/pdf")
    settings.document_gemini_synthetic_sha256 = ",".join([synthetic_digest(pages), synthetic_digest(education_pages)])
    a, b = create_account(), create_account()
    doc, _ = upload(a, fixture, "application/pdf")
    education_doc, _ = upload(b, education_fixture, "application/pdf")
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
        assert result.status_code == 200, f"Gemini route returned HTTP {result.status_code}: {result.json().get('detail')}"
        fields = result.json()["fields"]
        names = {f["field_name"]: f for f in fields}
        assert len(names) == len(fields)
        assert names["document_classification"]["field_value"] == "invoice"
        assert names["invoice_number"]["field_value"] == "SYN-TEST-001"
        assert names["due_date"]["field_value"] == "2030-02-15" and names["due_date"]["page_number"] == 2
        assert names["vendor"]["id"] == verified_id and names["vendor"]["review_status"] == "verified"
        assert names["vendor"]["field_value"] == existing["field_value"]
        for field in fields:
            if field["id"] != verified_id:
                assert field["review_status"] == "pending" and field["page_number"] in (1, 2)
        assert (await api.post(url + "/analyze", headers=headers(a))).json()["fields"] == fields
        assert (await api.post(url + "/analyze", headers=headers(b))).status_code == 404
        assert b["client"].table("document_fields").select("id").eq("document_id", doc["id"]).execute().data == []
        assert a["client"].table("documents").select("processing_status").eq("id", doc["id"]).single().execute().data["processing_status"] == "completed"
        print(f"PASS live Gemini invoice classification, {len(fields)} saved fields, page citations, verified value preserved, repeat/id isolation", flush=True)
        education_url = f"/api/documents/{education_doc['id']}"
        assert (await api.post(education_url + "/extract", headers=headers(b))).status_code == 200
        result = await api.post(education_url + "/analyze", headers=headers(b))
        assert result.status_code == 200, f"Education Gemini route returned HTTP {result.status_code}"
        names = {f["field_name"]: f for f in result.json()["fields"]}
        assert names["document_classification"]["field_value"] == "education_certificate"
        assert names["institution"]["field_value"] == "Fictional Example Academy"
        assert names["degree"]["field_value"] == "Diploma in Imaginary Studies"
        assert all(f["page_number"] == 1 and f["review_status"] == "pending" for f in names.values())
        print(f"PASS live Gemini education classification, {len(names)} saved pending page-1 fields", flush=True)


if __name__ == "__main__":
    assert os.environ.get("ELIVO_LIVE_INTELLIGENCE_TEST") == "1", "Explicit opt-in required"
    try:
        asyncio.run(run())
    finally:
        cleanup()
