"""Opt-in legacy Health upload and privacy regression with a mocked Gemini response."""
import asyncio
import os
from unittest.mock import patch

import httpx
import pymupdf

from app.main import app
from app.services import health_extraction as health
from app.services.document_intelligence import synthetic_digest
from app.services.text_extraction import extract_pages
from live_document_extraction import create_account, cleanup, settings, bucket


async def run():
    account = create_account()
    headers = {"Authorization": "Bearer " + account["token"]}
    with pymupdf.open() as pdf:
        pdf.new_page().insert_text((40, 50), "SYNTHETIC HEALTH REPORT\nFictional measurement: 42 units", fontsize=14)
        data = pdf.tobytes()
    settings.document_gemini_mode = "disabled"
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as api:
        with patch.object(health.genai, "Client") as gemini:
            response = await api.post("/api/health/records/upload", headers=headers, files={"file": ("fictional.pdf", data, "application/pdf")},
                                      data={"title": "Fictional report", "document_type": "Health"})
            assert response.status_code == 202, response.status_code
            doc = response.json()
            artifact = f"{account['id']}/.elivo-extraction/{doc['id']}.json"
            account["paths"].extend([doc["storage_path"], artifact])
            assert bucket.exists(artifact)
            gemini.assert_not_called()
            row = account["client"].table("documents").select("processing_status").eq("id", doc["id"]).single().execute().data
            assert row["processing_status"] == "failed"
        settings.document_gemini_mode = "synthetic"
        settings.document_gemini_synthetic_sha256 = synthetic_digest(extract_pages(data, "application/pdf"))
        with patch.object(health.genai, "Client") as gemini:
            gemini.return_value.models.generate_content.return_value.text = '{"measurements":[{"measurement_name":"Fictional measurement","numeric_value":42,"text_value":null,"unit":"units","measured_on":null}]}'
            response = await api.post(f"/api/health/records/{doc['id']}/retry-extraction", headers=headers)
            assert response.status_code == 202, response.status_code
            gemini.assert_called_once()
        rows = account["client"].table("health_measurements").select("*").eq("source_document_id", doc["id"]).execute().data
        assert len(rows) == 1 and rows[0]["review_status"] == "pending" and rows[0]["numeric_value"] == 42
        record = await api.get(f"/api/health/records/{doc['id']}", headers=headers)
        assert record.status_code == 200 and record.json()["processing_status"] == "completed"
        print("PASS legacy Health upload; privacy denial preserves text; approved fixture retry saves pending measurement (Gemini mocked)", flush=True)


if __name__ == "__main__":
    assert os.getenv("ELIVO_LIVE_HEALTH_PRIVACY_TEST") == "1", "Explicit opt-in required"
    try:
        asyncio.run(run())
    finally:
        cleanup()
