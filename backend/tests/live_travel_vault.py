"""Opt-in live ticket extraction, signed preview transfer and atomic journey reminder test."""
import asyncio
import os
from datetime import datetime, timezone
from hashlib import sha256
from uuid import uuid4

import httpx

from app.main import app
from live_document_extraction import accounts, admin, cleanup, create_account, upload, settings
from live_document_review_batch import pdf


async def run():
    a, b = create_account(), create_account()
    tickets = [
        ("bus_ticket", "BUS TICKET\nBooking ID: TEST12345\nJourney Date: 28/12/2035\nDeparture Time: 10:45 PM\nBoarding Point: Fictional Central\nDestination: Fictional East\nPIN: 123456\nName: Fictional Passenger", "22:45"),
        ("train_ticket", "Electronic Reservation Slip\nTrain No: 12627\nPNR: 1234567890\nDate of Journey: 29-12-2035\nDeparture at: 14:20\nBoarding Station: Fictional Central\nTo Station: Fictional East", "14:20"),
        ("flight_ticket", "Flight itinerary\nFlight No: XX123\nBooking Reference: ABCDEF\nDeparture: 30 Dec 2035 08:45\nFrom: BLR Fictional\nTo: DEL Fictional", "08:45"),
    ]
    uploaded = []
    for expected, text, clock in tickets:
        original = pdf(text)
        document, _ = upload(a, original, "application/pdf")
        a["client"].table("documents").update({"document_type": "auto_pending", "content_sha256": sha256(original).hexdigest()}).eq("id", document["id"]).execute()
        uploaded.append((document, original, expected, clock))
    headers = lambda account: {"Authorization": "Bearer " + account["token"]}
    async with httpx.AsyncClient(timeout=25) as transfer:
        # Preview uses a fresh short-lived signed URL for each file. Fetch every
        # upload twice while multiple private documents are present.
        for _ in range(2):
            for doc, original, _, _ in uploaded:
                url = a["client"].storage.from_(settings.supabase_documents_bucket).create_signed_url(doc["storage_path"], 300)["signedURL"]
                response = await transfer.get(url, headers={"Cache-Control": "no-store"})
                assert response.status_code == 200 and response.content == original
                try:
                    b["client"].storage.from_(settings.supabase_documents_bucket).create_signed_url(doc["storage_path"], 300)
                except Exception:
                    pass
                else:
                    raise AssertionError("Foreign account was able to sign a preview")
        print("PASS repeated fresh private signed preview URLs for three uploaded PDFs; cross-account sign denied", flush=True)

    api_url = os.environ.get("ELIVO_LIVE_API_URL")
    transport = None if api_url else httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url=api_url or "http://test", timeout=60) as api:
        for doc, original, expected, clock in uploaded:
            duplicate = await api.post("/api/documents/duplicate", headers=headers(a),
                                       json={"sha256": sha256(original).hexdigest(), "size": len(original)})
            assert duplicate.status_code == 200 and duplicate.json()["document_id"] == doc["id"]
            for action in ("extract", "analyze"):
                response = await api.post(f"/api/documents/{doc['id']}/{action}", headers=headers(a))
                assert response.status_code == 200, (action, response.status_code)
            review_path = f"/api/reconciliation/documents/{doc['id']}"
            response = await api.get(review_path, headers=headers(a))
            assert response.status_code == 200, (response.status_code, response.json().get("detail"))
            review = response.json()
            fields = {f["field_name"]: f for f in review["fields"]}
            assert fields["document_classification"]["field_value"] == expected, fields["document_classification"]["field_value"]
            assert not review["suggestions"] and "postal_code" not in fields
            assert review["needs_review"]
            assert len(review["reminder_proposals"]) == 1
            reminder = review["reminder_proposals"][0]
            assert reminder["time"] == clock
            assert (await api.get(review_path, headers=headers(b))).status_code == 404
            print(f"PASS live {expected} classification, fields, journey reminder and review ownership", flush=True)
            if os.environ.get("ELIVO_LIVE_TRAVEL_SAVE") != "1":
                continue
            changes = [{"field_id": f["id"], "action": "accept", "value": f["normalized_value"] or f["field_value"]}
                       for f in review["fields"] if f["id"] in review["routine_fields"]]
            scheduled = f"{reminder['date']}T{clock}:00+05:30"
            body = {"request_id": str(uuid4()), "snapshot": review["snapshot"], "changes": changes,
                    "reminders": [{"id": reminder["id"], "action": "accept", "date": reminder["date"], "scheduled_at": scheduled}]}
            assert (await api.post(review_path + "/save", headers=headers(b), json=body)).status_code == 404
            response = await api.post(review_path + "/save", headers=headers(a), json=body)
            assert response.status_code == 200, (response.status_code, response.json().get("detail"))
            assert (await api.post(review_path + "/save", headers=headers(a), json=body)).json()["replayed"]
            rows = a["client"].table("reminders").select("reminder_type,user_confirmed,reminder_at,due_date,source_document_id").eq("source_document_id", doc["id"]).execute().data
            assert len(rows) == 1
            assert rows[0]["reminder_type"] == "journey" and rows[0]["user_confirmed"] is True
            assert rows[0]["due_date"] == reminder["date"]
            assert datetime.fromisoformat(rows[0]["reminder_at"]).astimezone(timezone.utc) == datetime.fromisoformat(scheduled).astimezone(timezone.utc)
            assert not b["client"].table("reminders").select("id").eq("source_document_id", doc["id"]).execute().data
            assert not (await api.get(review_path, headers=headers(a))).json()["reminder_proposals"]
            print(f"PASS live {expected} exact scheduled time, atomic save, replay and duplicate prevention", flush=True)


if __name__ == "__main__":
    assert os.environ.get("ELIVO_LIVE_TRAVEL_TEST") == "1", "Explicit opt-in required"
    try:
        asyncio.run(run())
    finally:
        cleanup()
        for account in accounts:
            assert not admin.table("reminders").select("id").eq("owner_user_id", account["id"]).execute().data
