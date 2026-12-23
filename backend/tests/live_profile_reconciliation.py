"""Opt-in synthetic reconciliation test against the real Supabase schema and RLS."""
import asyncio
import os
from uuid import uuid4

import httpx
import pymupdf

from app.main import app
from app.services.document_review_batch import receipt_id_for
from app.services.document_intelligence import REVIEW_RECEIPT_FIELD
from live_document_extraction import accounts, admin, cleanup, create_account, upload


def pdf(text):
    with pymupdf.open() as document:
        document.new_page().insert_text((40, 50), text, fontsize=14)
        return document.tobytes()


async def run():
    a, b = create_account(), create_account()
    a["client"].table("profiles").upsert({"user_id": a["id"], "full_name": "Fictional Person", "city": "Pune"}, on_conflict="user_id").execute()
    family = str(uuid4())
    a["client"].table("family_profiles").insert({"id": family, "owner_user_id": a["id"], "full_name": "Fictional Member", "relationship": "Family"}).execute()
    source = pdf("DRIVING LICENCE\nFull Name: Fictional Person\nCity: Mumbai\nLicence Number: MH12 20200012345\nDOB: 19/04/1990")
    doc, _ = upload(a, source, "application/pdf")
    family_doc, _ = upload(a, pdf("PAN CARD\nFull Name: Fictional Member\nPAN: ABCDE0000F"), "application/pdf")
    a["client"].table("documents").update({"family_profile_id": family}).eq("id", family_doc["id"]).eq("owner_user_id", a["id"]).execute()
    headers = lambda account: {"Authorization": "Bearer " + account["token"]}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as api:
        async def process(document):
            url = f"/api/documents/{document['id']}"
            for action in ("extract", "analyze"):
                response = await api.post(f"{url}/{action}", headers=headers(a))
                assert response.status_code == 200, (action, response.status_code)
            response = await api.get(f"/api/reconciliation/documents/{document['id']}", headers=headers(a))
            assert response.status_code == 200, (response.status_code, response.json().get("detail"))
            return {p["field_name"]: p for p in response.json()["suggestions"]}

        async def resolve(proposal, decision="accept", account=a):
            body = {"document_id": proposal["document_id"], "field_id": proposal["id"], "token": proposal["token"], "decision": decision}
            return await api.post("/api/reconciliation/resolve", headers=headers(account), json=body)

        props = await process(doc)
        assert props["full_name"]["state"] == "matching" and props["city"]["state"] == "conflict"
        assert (await resolve(props["city"], account=b)).status_code == 404
        for key in ("city", "driving_licence_number", "date_of_birth"):
            response = await resolve(props[key]); assert response.status_code == 200, (key, response.status_code, response.json().get("detail"))
        a["client"].table("documents").delete().eq("id", doc["id"]).eq("owner_user_id", a["id"]).execute()
        assert not a["client"].table("document_fields").select("id").eq("document_id", doc["id"]).execute().data
        trusted = (await api.get("/api/reconciliation/trusted", headers=headers(a))).json()
        assert any(row["field_name"] == "driving_licence_number" and row["value"] == "MH1220200012345" for row in trusted)
        assert all(row["source_document_id"] is None for row in a["client"].table("profile_items").select("source_document_id").eq("owner_user_id", a["id"]).execute().data)
        assert any(row["field_name"] == "city" and row["value"] == "Pune" and row["historical"] for row in trusted)
        assert a["client"].table("profiles").select("city,date_of_birth").eq("user_id", a["id"]).single().execute().data == {"city":"Mumbai", "date_of_birth":"1990-04-19"}
        assert (await api.get("/api/reconciliation/trusted", headers=headers(b))).json() == []
        again, _ = upload(a, source, "application/pdf")
        recent = await process(again)
        assert recent["city"]["state"] == "matching" and recent["driving_licence_number"]["state"] == "matching"
        # The proposed RPC uses the existing authenticated INSERT/UPDATE rights
        # on document_fields. Exercise them without installing or invoking SQL.
        receipt_url = f"/api/reconciliation/documents/{again['id']}"
        before_receipt = (await api.get(receipt_url, headers=headers(a))).json()
        marker_id = receipt_id_for(again["id"])
        marker = {"id": marker_id, "owner_user_id": a["id"], "document_id": again["id"], "field_name": REVIEW_RECEIPT_FIELD,
                  "field_value": f"{uuid4()}:{'a'*64}:{'b'*64}", "review_status": "pending",
                  "normalized_value": None, "confidence_score": None, "page_number": None}
        assert a["client"].table("document_fields").insert(marker).execute().data
        assert a["client"].table("document_fields").update({"field_value": f"{uuid4()}:{'c'*64}:{'d'*64}"}).eq("id", marker_id).eq("owner_user_id", a["id"]).execute().data
        assert not b["client"].table("document_fields").select("id").eq("id", marker_id).execute().data
        assert not b["client"].table("document_fields").update({"field_value": "foreign"}).eq("id", marker_id).execute().data
        assert (await api.get(receipt_url, headers=headers(a))).json() == before_receipt
        cached = (await api.post(f"/api/documents/{again['id']}/analyze", headers=headers(a))).json()["fields"]
        assert all(row["field_name"] != REVIEW_RECEIPT_FIELD for row in cached)
        print("PASS live authenticated receipt insert/update, RLS isolation and hidden metadata with no SQL deployment", flush=True)

        conflicting, _ = upload(a, pdf("NATIONAL ID\nFull Name: Fictional Person\nCity: Chennai"), "application/pdf")
        conflict = (await process(conflicting))["city"]
        assert conflict["state"] == "conflict"
        assert (await resolve(conflict, "retain")).status_code == 200
        retained = (await api.get(f"/api/reconciliation/documents/{conflicting['id']}", headers=headers(a))).json()["suggestions"]
        assert next(row for row in retained if row["field_name"] == "city")["state"] == "dismissed"
        assert a["client"].table("profiles").select("city").eq("user_id", a["id"]).single().execute().data["city"] == "Mumbai"
        fprops = await process(family_doc)
        assert fprops["full_name"]["state"] == "matching"
        response = await resolve(fprops["pan_number"]); assert response.status_code == 200, response.status_code
        assert a["client"].table("family_profiles").update({"date_of_birth": "2000-01-01"}).eq("id", family).eq("owner_user_id", a["id"]).execute().data
        assert not b["client"].table("family_profiles").update({"date_of_birth": "2001-01-01"}).eq("id", family).execute().data
        saved_item = a["client"].table("profile_items").select("id").eq("owner_user_id", a["id"]).eq("category", f"document_information:{family}").eq("label", "pan_number").single().execute().data
        assert a["client"].table("profile_items").update({"value": "ABCDE0001F"}).eq("id", saved_item["id"]).eq("owner_user_id", a["id"]).execute().data
        assert not b["client"].table("profile_items").update({"value": "FOREIGN000"}).eq("id", saved_item["id"]).execute().data

        a["client"].table("documents").delete().eq("id", family_doc["id"]).eq("owner_user_id", a["id"]).execute()
        path = f"/api/reconciliation/trusted?family_profile_id={family}"
        assert any(row["field_name"] == "pan_number" for row in (await api.get(path, headers=headers(a))).json())
        assert (await api.get(path, headers=headers(b))).status_code == 404
        assert not any(row["field_name"] == "pan_number" for row in (await api.get("/api/reconciliation/trusted", headers=headers(a))).json())
        print("PASS live extraction, matching, conflict acceptance, independent trusted facts after deletion, family and account isolation", flush=True)


if __name__ == "__main__":
    assert os.environ.get("ELIVO_LIVE_RECONCILIATION_TEST") == "1", "Explicit opt-in required"
    try:
        asyncio.run(run())
    finally:
        cleanup()
        for account in accounts:
            for table in ("profile_items", "family_profiles"):
                assert not admin.table(table).select("id").eq("owner_user_id", account["id"]).execute().data
            assert not admin.table("profiles").select("user_id").eq("user_id", account["id"]).execute().data
