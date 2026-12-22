"""Opt-in real HTTP integration using the mobile service and synthetic fixtures."""
import base64
import json
import os
import socket
import subprocess
from threading import Thread
from time import sleep
from uuid import uuid4

import pymupdf
import uvicorn

from app.main import app
from app.services.document_intelligence import synthetic_digest
from app.services.text_extraction import extract_pages
from live_document_extraction import ROOT, create_account, cleanup, settings


def pdf(text):
    with pymupdf.open() as doc:
        doc.new_page().insert_text((40, 50), text, fontsize=14)
        return doc.tobytes()


def run():
    approved = pdf("SYNTHETIC IDENTITY DOCUMENT\nFull Name: Fictional Placeholder\nCity: Imaginary City\nDocument Number: TEST-000")
    blocked = pdf("SYNTHETIC HEALTH REPORT\nReference Number: FICTITIOUS-001")
    invalid = b"%PDF-1.4\nsynthetic invalid document"
    settings.document_gemini_mode = "synthetic"
    settings.document_gemini_synthetic_sha256 = synthetic_digest(extract_pages(approved, "application/pdf"))
    account = create_account()
    fixtures = []
    for kind, category, body, expected in [
        ("Fictional identity", "Personal", approved, "completed"),
        ("Fictional health report", "Health", blocked, "analysis_blocked"),
        ("Synthetic invalid file", "Personal", invalid, "extraction_failed"),
    ]:
        doc_id = str(uuid4())
        folder = "health" if category == "Health" else "vault"
        account["paths"].extend([f"{account['id']}/{folder}/{doc_id}.pdf", f"{account['id']}/.elivo-extraction/{doc_id}.json"])
        fixtures.append({"id": doc_id, "kind": kind, "category": category, "bytes": base64.b64encode(body).decode(), "expected": expected})
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", access_log=False)
        server = uvicorn.Server(config)
        thread = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(100):
                if server.started:
                    break
                sleep(0.05)
            assert server.started
            env = {"url": settings.supabase_url, "key": settings.supabase_anon_key,
                   "owner": account["id"], "email": account["email"], "password": account["password"],
                   "api": f"http://127.0.0.1:{port}", "fixtures": fixtures}
            subprocess.run(["node", "tests/document-processing.live.cjs"], cwd=ROOT,
                           input=json.dumps(env), text=True, check=True, timeout=180)
        finally:
            server.should_exit = True
            thread.join(timeout=15)


if __name__ == "__main__":
    assert os.getenv("ELIVO_LIVE_MOBILE_PROCESSING_TEST") == "1", "Explicit opt-in required"
    try:
        run()
    finally:
        cleanup()
