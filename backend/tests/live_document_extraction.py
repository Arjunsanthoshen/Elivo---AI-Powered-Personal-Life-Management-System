"""Opt-in live integration; creates and removes only its own disposable accounts."""
import asyncio
import json
import os
from pathlib import Path
import secrets
import subprocess
from uuid import uuid4

import httpx
from supabase import create_client

from app.core.config import get_settings
from app.core.supabase import get_service_client, get_user_client
from app.main import app
from test_text_extraction import sample_pdf, sample_image

ROOT = Path(__file__).resolve().parents[2]
settings = get_settings()
admin = get_service_client()
bucket = admin.storage.from_(settings.supabase_documents_bucket)
accounts = []


def create_account():
    email = f"elivo-extraction-{uuid4()}@example.com"
    password = "Qa7!" + secrets.token_hex(24)
    user = admin.auth.admin.create_user({"email": email, "password": password, "email_confirm": True}).user
    account = {"id": str(user.id), "email": email, "password": password, "paths": []}
    accounts.append(account)
    auth = create_client(settings.supabase_url, settings.supabase_anon_key)
    session = auth.auth.sign_in_with_password({"email": email, "password": password}).session
    account["token"] = session.access_token
    account["client"] = get_user_client(session.access_token)
    return account


def upload(account, data, mime):
    doc_id = str(uuid4())
    extension = {'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg'}[mime]
    path = f"{account['id']}/vault/{doc_id}.{extension}"
    artifact = f"{account['id']}/.elivo-extraction/{doc_id}.json"
    account["paths"].extend([path, artifact])
    account["client"].storage.from_(settings.supabase_documents_bucket).upload(
        path, data, {"content-type": mime, "upsert": "false"}
    )
    doc = {"id": doc_id, "owner_user_id": account["id"], "title": "Synthetic extraction test",
           "document_type": "Personal", "storage_path": path, "mime_type": mime,
           "file_size_bytes": len(data), "processing_status": "uploaded"}
    account["client"].table("documents").insert(doc).execute()
    return doc, artifact


def status(account, doc):
    return account["client"].table("documents").select("processing_status").eq("id", doc["id"]).single().execute().data["processing_status"]


async def run():
    a, b = create_account(), create_account()
    digital, digital_artifact = upload(a, sample_pdf("digital", "digital"), "application/pdf")
    mixed, mixed_artifact = upload(a, sample_pdf("digital", "scanned", "mixed"), "application/pdf")
    image, image_artifact = upload(b, sample_image(), "image/png")
    blank, blank_artifact = upload(a, sample_pdf("blank"), "application/pdf")

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as api:
        def headers(account):
            return {"Authorization": "Bearer " + account["token"]}

        async def extract(account, doc):
            return await api.post(f"/api/documents/{doc['id']}/extract", headers=headers(account))

        async def get(account, doc):
            return await api.get(f"/api/documents/{doc['id']}/text", headers=headers(account))

        assert (await api.get(f"/api/documents/{digital['id']}/text")).status_code == 401
        assert (await get(b, digital)).status_code == 404
        assert (await extract(b, digital)).status_code == 404
        assert status(a, digital) == "uploaded"
        print("PASS anonymous and cross-account API access blocked", flush=True)

        result = await extract(a, digital)
        assert result.status_code == 200, (result.status_code, result.text)
        pages = result.json()["pages"]
        assert [p["text"] for p in pages] == ["Digital page text"] * 2
        assert status(a, digital) == "completed"
        payload = json.loads(bucket.download(digital_artifact))
        assert payload["pages"] == pages and payload["document_id"] == digital["id"]
        assert (await get(a, digital)).json()["pages"] == pages
        assert (await extract(a, digital)).json()["pages"] == pages
        assert bucket.download(digital_artifact) == json.dumps(payload, ensure_ascii=False).encode()
        print("PASS digital PDF; DB status, JSON persistence, GET and completed duplicate", flush=True)

        # Start the OCR job and observe the real committed claim before issuing a second request.
        job = asyncio.create_task(extract(a, mixed))
        observed = False
        for _ in range(120):
            await asyncio.sleep(0.1)
            if await asyncio.to_thread(status, a, mixed) == "processing":
                observed = True
                break
            if job.done():
                break
        assert observed, "Did not observe processing status"
        duplicate = await extract(a, mixed)
        assert duplicate.status_code == 202, (duplicate.status_code, duplicate.text)
        assert (await get(a, mixed)).json()["processing_status"] == "processing"
        result = await job
        assert result.status_code == 200, (result.status_code, result.text)
        pages = result.json()["pages"]
        assert [p["method"] for p in pages] == ["digital", "ocr", "mixed"]
        assert "ELIVO SAMPLE 123" in pages[1]["text"] and "ELIVO SAMPLE 123" in pages[2]["text"]
        assert json.loads(bucket.download(mixed_artifact))["pages"] == pages
        assert status(a, mixed) == "completed"
        print("PASS mixed PDF with real OCR; uploaded → processing → completed; concurrent duplicate 202", flush=True)

        result = await extract(b, image)
        assert result.status_code == 200, (result.status_code, result.text)
        assert "ELIVO SAMPLE 123" in result.json()["pages"][0]["text"]
        assert json.loads(bucket.download(image_artifact))["pages"] == result.json()["pages"]
        assert status(b, image) == "completed"
        for actor, doc, artifact in [(a, image, image_artifact), (b, mixed, mixed_artifact)]:
            assert (await get(actor, doc)).status_code == 404
            assert (await extract(actor, doc)).status_code == 404
            try:
                actor["client"].storage.from_(settings.supabase_documents_bucket).download(artifact)
            except Exception:
                pass
            else:
                raise AssertionError("Foreign JSON storage download succeeded")
        print("PASS image OCR and bidirectional API/storage isolation", flush=True)

        for _ in range(2):
            result = await extract(a, blank)
            assert result.status_code == 422, (result.status_code, result.text)
            assert status(a, blank) == "failed"
            assert (await get(a, blank)).json()["pages"] is None
        assert not bucket.exists(blank_artifact)
        print("PASS empty extraction fails, retry stays failed, no JSON artifact", flush=True)

    duplicate = {**digital, "id": str(uuid4()), "title": "Synthetic duplicate reference"}
    a["client"].table("documents").insert(duplicate).execute()
    data = {"url": settings.supabase_url, "key": settings.supabase_anon_key, "email": a["email"],
            "password": a["password"], "owner": a["id"], "document": digital,
            "duplicate": duplicate, "artifact": digital_artifact}
    subprocess.run(["node", "tests/document-extraction-cleanup.live.cjs"], cwd=ROOT, input=json.dumps(data),
                   text=True, check=True, timeout=60)
    assert not bucket.exists(digital_artifact) and not bucket.exists(digital["storage_path"])
    assert bucket.exists(mixed_artifact) and bucket.exists(image_artifact)
    print("PASS service-role verification of cleanup and unrelated JSON preservation", flush=True)


def cleanup():
    for account in accounts:
        if account["paths"]:
            bucket.remove(account["paths"])
        admin.table("documents").delete().eq("owner_user_id", account["id"]).execute()
        admin.auth.admin.delete_user(account["id"])
        for table in ("documents", "document_fields", "health_measurements"):
            assert not admin.table(table).select("id").eq("owner_user_id", account["id"]).execute().data
        for folder in ("vault", "health", ".elivo-extraction"):
            assert not bucket.list(f"{account['id']}/{folder}")
        try:
            admin.auth.admin.get_user_by_id(account["id"])
        except Exception as exc:
            assert getattr(exc, "status", None) == 404
        else:
            raise AssertionError("Disposable account still exists")
        print("CLEAN disposable account, database rows and storage verified absent", flush=True)


if __name__ == "__main__":
    assert os.environ.get("ELIVO_LIVE_EXTRACTION_TEST") == "1", "Explicit opt-in required"
    try:
        asyncio.run(run())
    finally:
        cleanup()
