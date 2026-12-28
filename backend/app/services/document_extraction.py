"""Owner-scoped document retrieval and extraction state transitions."""
import json
import re
from dataclasses import asdict
from uuid import UUID

from storage3.exceptions import StorageApiError

from app.core.config import get_settings
from app.services.text_extraction import ExtractedPage, extract_pages


class DocumentNotFound(Exception):
    pass


def owned_document(client, owner_user_id: str, document_id: str) -> dict:
    rows = (client.table("documents").select("*")
            .eq("id", document_id).eq("owner_user_id", owner_user_id)
            .limit(1).execute().data or [])
    if not rows or str(rows[0]["owner_user_id"]) != owner_user_id:
        raise DocumentNotFound()
    document = rows[0]
    path = document.get("storage_path", "")
    parts = path.split("/") if isinstance(path, str) else []
    if (len(parts) < 2 or parts[0] != owner_user_id
            or parts[1] == ".elivo-extraction"
            or any(part in {"", ".", ".."} or chr(92) in part for part in parts)):
        raise DocumentNotFound()
    return document


def is_legacy_health_document(document: dict) -> bool:
    # Health API uploads use a separate random filename; Vault uploads use
    # the document ID itself. Only the former use the legacy measurement job.
    filename = document["storage_path"].rsplit("/", 1)[-1]
    return (document["storage_path"].startswith(f'{document["owner_user_id"]}/health/')
            and filename.rsplit(".", 1)[0] != str(document["id"]))


def document_bucket(document: dict) -> str:
    """Resolve the Storage bucket for a document row without altering paths."""
    settings = get_settings()
    return (
        settings.supabase_health_bucket
        if is_legacy_health_document(document)
        else settings.supabase_documents_bucket
    )


def transition_status(client, document: dict, previous: str, target: str) -> bool:
    """Compare-and-set prevents competing requests claiming the same document."""
    result = (client.table("documents").update({"processing_status": target})
              .eq("id", document["id"]).eq("owner_user_id", document["owner_user_id"])
              .eq("storage_path", document["storage_path"])
              .eq("processing_status", previous).execute())
    return bool(result.data)


def extract_owned_pages(client, document: dict) -> list[ExtractedPage]:
    settings = get_settings()
    size = document.get("file_size_bytes")
    if size is not None and not 0 < size <= settings.max_upload_bytes:
        raise ValueError("Document size is outside the extraction limit.")
    file_bytes = client.storage.from_(document_bucket(document)).download(document["storage_path"])
    if not 0 < len(file_bytes) <= settings.max_upload_bytes:
        raise ValueError("Downloaded document size is outside the extraction limit.")
    if size is not None and size != len(file_bytes):
        raise ValueError("Downloaded document size differs from its metadata.")
    pages = extract_pages(file_bytes, document["mime_type"].lower())
    if not any(page.text.strip() for page in pages):
        raise ValueError("No readable text was extracted.")
    return pages


def _artifact_path(document: dict) -> str:
    owner = str(UUID(str(document["owner_user_id"])))
    document_id = str(UUID(str(document["id"])))
    return f"{owner}/.elivo-extraction/{document_id}.json"


def document_filename(document: dict, artifact: dict | None = None) -> str | None:
    candidate = artifact.get("original_filename") if artifact and "original_filename" in artifact else document.get("title")
    if not isinstance(candidate, str) or len(candidate) > 200:
        return None
    name = re.split(r"[/\\]", candidate.strip())[-1]
    return name if re.search(r"\.(?:pdf|png|jpe?g|webp|heic|heif)$", name, re.I) else None


_FILENAME_UNSET = object()


def save_extracted_pages(client, document: dict, pages: list[ExtractedPage], *, original_filename=_FILENAME_UNSET) -> None:
    """Store a private, versioned extraction artifact until text-only DB rows are supported."""
    path = _artifact_path(document)
    if document["storage_path"] == path:
        raise ValueError("An extraction artifact cannot be its own source.")
    payload = {
        "version": 1,
        "document_id": str(document["id"]),
        "source_path": document["storage_path"],
        "mime_type": document["mime_type"],
        "file_size_bytes": document.get("file_size_bytes"),
        "pages": [asdict(page) for page in pages],
        "original_filename": document_filename(document) if original_filename is _FILENAME_UNSET else original_filename,
    }
    client.storage.from_(document_bucket(document)).upload(
        path, json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        file_options={"content-type": "application/json", "upsert": "true", "cache-control": "0"},
    )


def load_extraction_artifact(client, document: dict) -> dict | None:
    try:
        data = client.storage.from_(document_bucket(document)).download(_artifact_path(document))
    except StorageApiError as exc:
        if str(exc.status) == "404" or exc.code in {"NoSuchKey", "ObjectNotFound"}:
            return None
        raise
    try:
        payload = json.loads(data)
    except (ValueError, UnicodeError):
        return None
    if not isinstance(payload, dict):
        return None
    if (payload.get("version") != 1 or payload.get("document_id") != str(document["id"])
            or payload.get("source_path") != document["storage_path"]
            or payload.get("mime_type") != document["mime_type"]
            or payload.get("file_size_bytes") != document.get("file_size_bytes")):
        return None
    try:
        pages = [ExtractedPage(**page) for page in payload["pages"]]
    except (KeyError, TypeError):
        return None
    if (not pages or any(type(page.page_number) is not int or page.page_number != index
                         or not isinstance(page.text, str) or not isinstance(page.method, str)
                         or page.method not in {"digital", "ocr", "mixed"}
                         for index, page in enumerate(pages, 1))
            or not any(page.text.strip() for page in pages)):
        return None
    return payload


def load_analysis_source(client, document: dict) -> tuple[list[ExtractedPage] | None, str | None]:
    artifact = load_extraction_artifact(client, document)
    pages = [ExtractedPage(**page) for page in artifact["pages"]] if artifact else None
    return pages, document_filename(document, artifact)


def load_extracted_pages(client, document: dict) -> list[ExtractedPage] | None:
    artifact = load_extraction_artifact(client, document)
    return [ExtractedPage(**page) for page in artifact["pages"]] if artifact else None


def save_analysis_failure(client, document: dict, reason: str) -> None:
    """Persist only a safe failure code alongside the existing private text."""
    artifact = load_extraction_artifact(client, document)
    if artifact is None:
        return
    artifact["analysis_failure"] = reason
    client.storage.from_(document_bucket(document)).upload(
        _artifact_path(document), json.dumps(artifact, ensure_ascii=False).encode("utf-8"),
        file_options={"content-type": "application/json", "upsert": "true", "cache-control": "0"},
    )
