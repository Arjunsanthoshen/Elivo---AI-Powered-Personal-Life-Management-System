"""Disposable-account test of the authenticated document review batch API."""
import asyncio
import os
from uuid import uuid4
from postgrest.exceptions import APIError
from app.services import document_review_batch as batch, profile_reconciliation as reconciliation

import httpx
import pymupdf

from app.main import app
from live_document_extraction import accounts, admin, cleanup, create_account, upload


def pdf(text):
    with pymupdf.open() as document:
        document.new_page().insert_text((40, 50), text, fontsize=14)
        return document.tobytes()


async def run():
    a, b = create_account(), create_account()
    a["client"].table("profiles").upsert({"user_id": a["id"], "full_name": "Fictional Person", "city": "Pune"}, on_conflict="user_id").execute()
    document, _ = upload(a, pdf("DRIVING LICENCE\nName: Fictional Person\nLicence Number: MH12 20200012345\nPermanent Address: 10 Fictional Road\nCity: Mumbai\nDOB: 19/04/1990\nExpiry Date: 31/12/2035"), "application/pdf")
    url = f"/api/reconciliation/documents/{document['id']}"
    auth = lambda account: {"Authorization": "Bearer " + account["token"]}
    api_url = os.environ.get("ELIVO_LIVE_API_URL")
    async with httpx.AsyncClient(transport=None if api_url else httpx.ASGITransport(app=app), base_url=api_url or "http://test", timeout=60) as api:
        for step in ("extract", "analyze"):
            response = await api.post(f"/api/documents/{document['id']}/{step}", headers=auth(a))
            assert response.status_code == 200, (step, response.status_code)
        response = await api.get(url, headers=auth(a))
        assert response.status_code == 200, (response.status_code, response.json().get("detail"))
        fetched = response.json()
        proposals = {row["field_name"]: row for row in fetched["suggestions"]}
        assert proposals["permanent_address"]["profile_field"] == "address_line"
        assert proposals["city"]["state"] == "conflict" and proposals["full_name"]["state"] == "matching"
        assert (await api.get(url, headers=auth(b))).status_code == 404
        reminder = next(p for p in fetched["reminder_proposals"] if p["date"] == "2035-12-31")
        body = {"request_id": str(uuid4()), "snapshot": fetched["snapshot"], "changes": [],
                "reminders": [{"id": reminder["id"], "action": "accept", "date": reminder["date"]}]}
        for row in fetched["fields"]:
            if row["id"] not in fetched["routine_fields"]:
                continue
            name = row["field_name"]
            value = "11 Fictional Road" if name == "permanent_address" else row.get("normalized_value") or row["field_value"]
            body["changes"].append({"field_id": row["id"], "action": "remove" if name == "city" else "accept", "value": value})
        assert (await api.post(url + "/save", headers=auth(b), json=body)).status_code == 404
        profile_before = a["client"].table("profiles").select("*").eq("user_id", a["id"]).single().execute().data
        invalid = {**body, "changes": [{**change, "action": "accept"} if change["field_id"] == proposals["city"]["id"] else change for change in body["changes"]]}
        assert (await api.post(url + "/save", headers=auth(a), json=invalid)).status_code == 422
        # Force a late failed write through the authenticated deployed RPC.
        # The reminder insert occurs before source-field verification, so a
        # bogus field ID must roll both it and the profile patch back.
        doc, trusted, fields = reconciliation.document_review(a["client"], a["id"], document["id"], a["email"])
        plan = batch.prepare(doc, trusted, fields, body)
        bad_plan = {**plan, "field_changes": [*plan["field_changes"], {"id": str(uuid4()), "normalized_value": "Synthetic", "review_status": "verified"}]}
        try:
            a["client"].rpc("save_document_review", {"p_document_id": document["id"], "p_plan": bad_plan}).execute()
        except APIError as error:
            assert error.code == "40001", error.code
        else:
            raise AssertionError("Malformed source unexpectedly committed")
        assert not a["client"].table("reminders").select("id").eq("source_document_id", document["id"]).execute().data
        assert a["client"].table("profiles").select("*").eq("user_id", a["id"]).single().execute().data == profile_before
        print("PASS deployed transaction rolled back reminder and profile writes", flush=True)
        response = await api.post(url + "/save", headers=auth(a), json=body)
        if response.status_code == 503 and "transaction function" in response.json().get("detail", ""):
            assert a["client"].table("profiles").select("*").eq("user_id", a["id"]).single().execute().data == profile_before
            unchanged = (await api.get(url, headers=auth(a))).json()
            assert unchanged["snapshot"] == fetched["snapshot"]
            print("PASS live authenticated reconciliation, residential address mapping, conflict validation, account isolation and no writes when SQL function is missing", flush=True)
            print("PENDING live commit: install backend/sql/save_document_review.sql", flush=True)
            return
        assert response.status_code == 200, (response.status_code, response.json().get("detail"))
        assert response.json()["saved"]
        saved_reminders = a["client"].table("reminders").select("id,title,due_date,reminder_at,source_document_id,reminder_type,user_confirmed").eq("owner_user_id", a["id"]).eq("source_document_id", document["id"]).execute().data
        assert len(saved_reminders) == 1 and saved_reminders[0]["due_date"] == "2035-12-31"
        assert saved_reminders[0]["reminder_type"] == "expiry" and saved_reminders[0]["user_confirmed"]
        assert not b["client"].table("reminders").select("id").eq("source_document_id", document["id"]).execute().data
        replay = await api.post(url + "/save", headers=auth(a), json=body)
        assert replay.status_code == 200 and replay.json()["replayed"]
        profile = a["client"].table("profiles").select("address_line,city").eq("user_id", a["id"]).single().execute().data
        assert profile == {"address_line": "11 Fictional Road", "city": "Pune"}
        after = (await api.get(url, headers=auth(a))).json()
        assert next(row for row in after["suggestions"] if row["field_name"] == "city")["state"] == "dismissed"
        assert next(row for row in after["suggestions"] if row["field_name"] == "permanent_address")["state"] == "matching"
        a["client"].table("documents").delete().eq("id", document["id"]).eq("owner_user_id", a["id"]).execute()
        assert a["client"].table("profiles").select("address_line").eq("user_id", a["id"]).single().execute().data["address_line"] == "11 Fictional Road"
        trusted = (await api.get("/api/reconciliation/trusted", headers=auth(a))).json()
        assert any(row["field_name"] == "driving_licence_number" for row in trusted)
        print("PASS live atomic batch, replay, field removal, conflict protection, address persistence, deletion independence and account isolation", flush=True)


if __name__ == "__main__":
    assert os.environ.get("ELIVO_LIVE_BATCH_TEST") == "1", "Explicit opt-in required"
    try:
        asyncio.run(run())
    finally:
        cleanup()
        for account in accounts:
            assert not admin.table("reminders").select("id").eq("owner_user_id", account["id"]).execute().data
            assert not admin.table("profile_items").select("id").eq("owner_user_id", account["id"]).execute().data
