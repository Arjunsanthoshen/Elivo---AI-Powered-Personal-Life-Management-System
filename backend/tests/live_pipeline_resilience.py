"""Opt-in synthetic live database/HTTP fault, interruption and size regression."""
import asyncio
from io import BytesIO
import json
import os
import socket
from threading import Event, Thread
from time import sleep
from unittest.mock import patch

import httpx
import numpy as np
import pymupdf
import uvicorn
from google.genai.errors import APIError
from PIL import Image, ImageDraw, ImageFont

from app.main import app
from app.routers import documents
from app.services import document_intelligence as intelligence
from app.services.text_extraction import extract_pages
from live_document_extraction import create_account, upload, cleanup, status, settings, bucket
from test_text_extraction import sample_pdf
from live_document_intelligence import invoice


def large_jpeg():
    image = Image.fromarray(np.random.default_rng(123).integers(0, 256, (2500, 3000, 3), dtype=np.uint8))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, 3000, 650), fill="white")
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 150)
    draw.text((80, 160), "SYNTHETIC LARGE JPG 123", font=font, fill="black")
    output = BytesIO()
    image.save(output, format="JPEG", quality=95)
    data = output.getvalue()
    assert 5_600_000 < len(data) <= settings.max_upload_bytes, len(data)
    return data


def many_pages(count):
    with pymupdf.open() as pdf:
        for i in range(count):
            page = pdf.new_page()
            page.insert_text((32, 40), f"Synthetic page {i + 1}\n" + "\n".join(
                f"Fictional line {j}: " + "example test data " * 4 for j in range(12)
            ), fontsize=9)
        return pdf.tobytes()


async def run(api):
    account = create_account()
    headers = {"Authorization": "Bearer " + account["token"]}

    async def post(doc, action="extract"):
        return await api.post(f"/api/documents/{doc['id']}/{action}", headers=headers)

    async def state(doc):
        result = await api.get(f"/api/documents/{doc['id']}/processing", headers=headers)
        assert result.status_code == 200, result.status_code
        return result.json()

    # Pause a real request after its database claim. Disconnect the HTTP client,
    # then release the worker and verify a second request cannot claim it.
    doc, artifact = upload(account, sample_pdf("digital", "digital"), "application/pdf")
    entered, resume = Event(), Event()
    original = documents.extract_owned_pages

    def hold(client, row):
        entered.set()
        if not resume.wait(30):
            raise RuntimeError("Synthetic test timeout")
        return original(client, row)

    with patch.object(documents, "extract_owned_pages", side_effect=hold) as worker:
        job = asyncio.create_task(post(doc))
        try:
            assert await asyncio.to_thread(entered.wait, 20)
            assert (await state(doc))["stage"] == "extracting"
            job.cancel()
            try:
                await job
            except asyncio.CancelledError:
                pass
            assert (await post(doc)).status_code == 202
        finally:
            resume.set()
        for _ in range(60):
            if await asyncio.to_thread(status, account, doc) == "completed":
                break
            await asyncio.sleep(0.25)
        assert status(account, doc) == "completed"
        assert (await post(doc)).status_code == 200
        assert worker.call_count == 1
    assert len(json.loads(bucket.download(artifact))["pages"]) == 2
    print("PASS real HTTP disconnect, duplicate request 202, resumed/committed extraction exactly once", flush=True)

    # Backend storage-write fault after text extraction, then safe retry.
    failed, failed_artifact = upload(account, sample_pdf("digital"), "application/pdf")
    with patch.object(documents, "save_extracted_pages", side_effect=OSError("simulated storage failure")):
        assert (await post(failed)).status_code == 422
    assert (await state(failed))["stage"] == "extraction_failed"
    assert not bucket.exists(failed_artifact)
    assert (await post(failed)).status_code == 200
    assert bucket.exists(failed_artifact)
    print("PASS simulated storage outage, failed status and successful retry", flush=True)

    image = large_jpeg()
    large, large_artifact = upload(account, image, "image/jpeg")
    result = await post(large)
    assert result.status_code == 200, result.status_code
    assert "SYNTHETIC LARGE JPG 123" in result.json()["pages"][0]["text"]
    assert bucket.exists(large_artifact)
    print(f"PASS large synthetic JPEG ({len(image)/1_000_000:.2f} MB, 3000x2500), live upload and OCR", flush=True)

    maximum, maximum_artifact = upload(account, many_pages(200), "application/pdf")
    result = await post(maximum)
    assert result.status_code == 200 and len(result.json()["pages"]) == 200
    assert len(json.loads(bucket.download(maximum_artifact))["pages"]) == 200
    assert (await state(maximum))["reason"] == "input_limit"
    with patch.object(intelligence.genai, "Client") as gemini:
        assert (await post(maximum, "analyze")).status_code == 413
        gemini.assert_not_called()
    over, over_artifact = upload(account, many_pages(201), "application/pdf")
    assert (await post(over)).status_code == 422
    assert not bucket.exists(over_artifact)
    print("PASS 200-page extraction, 201-page rejection, oversized analysis blocked before Gemini", flush=True)

    body = invoice()
    pages = extract_pages(body, "application/pdf")
    approved, approved_artifact = upload(account, body, "application/pdf")
    assert (await post(approved)).status_code == 200
    settings.document_gemini_mode = "disabled"
    with patch.object(intelligence.genai, "Client") as gemini:
        assert (await post(approved, "analyze")).status_code == 503
        gemini.assert_not_called()
    settings.document_gemini_mode = "synthetic"
    settings.document_gemini_synthetic_sha256 = "0" * 64
    with patch.object(intelligence.genai, "Client") as gemini:
        assert (await post(approved, "analyze")).status_code == 503
        gemini.assert_not_called()
    settings.document_gemini_synthetic_sha256 = intelligence.synthetic_digest(pages)
    with patch.object(intelligence, "analyze_pages", side_effect=APIError(429, {"error": {"message": "synthetic rate limit"}})):
        response = await post(approved, "analyze")
        assert response.status_code == 429 and response.headers["Retry-After"] == "60"
    assert (await state(approved))["reason"] == "rate_limit"
    assert json.loads(bucket.download(approved_artifact))["analysis_failure"] == "rate_limit"
    with patch.object(intelligence, "analyze_pages", side_effect=APIError(503, {"error": {"message": "synthetic outage"}})):
        assert (await post(approved, "analyze")).status_code == 503
    assert (await state(approved))["reason"] == "unavailable"
    assert status(account, approved) == "completed"
    print("PASS privacy denial, simulated Gemini rate limit/outage, persisted retry status and preserved text", flush=True)
    # A real approved synthetic retry, with no duplicate artificial values.
    result = await post(approved, "analyze")
    assert result.status_code == 200, result.status_code
    assert (await state(approved))["stage"] == "completed"
    assert (await post(approved, "analyze")).json()["fields"] == result.json()["fields"]
    print("PASS real Gemini retry after simulated failures and idempotent persisted fields", flush=True)


def main():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(app, log_level="warning", access_log=False))
        thread = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        port = sock.getsockname()[1]
        thread.start()
        try:
            for _ in range(100):
                if server.started:
                    break
                sleep(0.05)
            assert server.started

            async def run_http():
                async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{port}", timeout=180) as api:
                    await run(api)

            asyncio.run(run_http())
        finally:
            server.should_exit = True
            thread.join(timeout=20)


if __name__ == "__main__":
    assert os.getenv("ELIVO_LIVE_RESILIENCE_TEST") == "1", "Explicit opt-in required"
    try:
        main()
    finally:
        cleanup()
