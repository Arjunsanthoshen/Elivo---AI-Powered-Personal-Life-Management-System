import os
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from app.core.config import Settings
from app.routers.documents import DuplicateLookup, find_duplicate
from app.services.document_extraction import (
    document_bucket,
    extract_owned_pages,
    load_extraction_artifact,
    save_analysis_failure,
    save_extracted_pages,
)
from app.services.text_extraction import ExtractedPage


class StorageBucketConfigTests(unittest.TestCase):
    def test_defaults_preserve_backward_compatibility(self):
        with patch.dict(os.environ, {}, clear=True):
            cfg = Settings(_env_file=None)
        self.assertEqual(cfg.supabase_documents_bucket, "documents")
        self.assertEqual(cfg.supabase_health_bucket, "documents")
        self.assertEqual(cfg.supabase_food_bucket, "food-logs")

    def test_env_loads_all_three_separate_buckets(self):
        env = {
            "SUPABASE_DOCUMENTS_BUCKET": "documents",
            "SUPABASE_HEALTH_BUCKET": "health-records",
            "SUPABASE_FOOD_BUCKET": "food-logs",
        }
        with patch.dict(os.environ, env, clear=True):
            cfg = Settings(_env_file=None)
        self.assertEqual(cfg.supabase_documents_bucket, "documents")
        self.assertEqual(cfg.supabase_health_bucket, "health-records")
        self.assertEqual(cfg.supabase_food_bucket, "food-logs")

    def test_document_bucket_routes_vault_and_legacy_health_separately(self):
        settings = SimpleNamespace(
            supabase_documents_bucket="custom-documents",
            supabase_health_bucket="health-records",
            supabase_food_bucket="food-logs",
        )
        owner = "00000000-0000-0000-0000-000000000001"
        doc_id = "00000000-0000-0000-0000-000000000002"
        vault_doc = {"id": doc_id, "owner_user_id": owner, "storage_path": f"{owner}/vault/{doc_id}.pdf"}
        vault_health_cat = {"id": doc_id, "owner_user_id": owner, "storage_path": f"{owner}/health/{doc_id}.pdf"}
        legacy_health = {"id": doc_id, "owner_user_id": owner, "storage_path": f"{owner}/health/rand-report.pdf"}

        with patch("app.services.document_extraction.get_settings", return_value=settings):
            self.assertEqual(document_bucket(vault_doc), "custom-documents")
            self.assertEqual(document_bucket(vault_health_cat), "custom-documents")
            self.assertEqual(document_bucket(legacy_health), "health-records")

    def test_extraction_helpers_use_documents_bucket_for_vault_docs(self):
        settings = SimpleNamespace(
            supabase_documents_bucket="vault-docs",
            supabase_health_bucket="health-records",
            max_upload_bytes=10 * 1024 * 1024,
        )
        owner = "00000000-0000-0000-0000-000000000001"
        doc_id = "00000000-0000-0000-0000-000000000002"
        doc = {
            "id": doc_id,
            "owner_user_id": owner,
            "title": "sample.pdf",
            "storage_path": f"{owner}/vault/{doc_id}.pdf",
            "mime_type": "application/pdf",
            "file_size_bytes": 4,
        }
        client = MagicMock()
        bucket = client.storage.from_.return_value
        bucket.download.return_value = b"%PDF"
        page = ExtractedPage(page_number=1, text="Synthetic content", method="digital")

        with (
            patch("app.services.document_extraction.get_settings", return_value=settings),
            patch("app.services.document_extraction.extract_pages", return_value=[page]),
        ):
            self.assertEqual(extract_owned_pages(client, doc), [page])
            save_extracted_pages(client, doc, [page])
            artifact_bytes = bucket.upload.call_args.args[1]
            bucket.download.return_value = artifact_bytes
            self.assertIsNotNone(load_extraction_artifact(client, doc))
            save_analysis_failure(client, doc, "synthetic_error")

        used_buckets = [call.args[0] for call in client.storage.from_.call_args_list]
        self.assertTrue(used_buckets)
        self.assertTrue(all(name == "vault-docs" for name in used_buckets), used_buckets)

    def test_duplicate_lookup_downloads_from_documents_bucket(self):
        import hashlib
        owner = "00000000-0000-0000-0000-000000000001"
        doc_id = "00000000-0000-0000-0000-000000000002"
        payload = b"%PDF-synthetic"
        digest = hashlib.sha256(payload).hexdigest()
        doc = {
            "id": doc_id,
            "owner_user_id": owner,
            "storage_path": f"{owner}/vault/{doc_id}.pdf",
            "file_size_bytes": len(payload),
            "content_sha256": None,
        }
        client = MagicMock()
        table = client.table.return_value
        # First query checks known content_sha256; second returns legacy candidate row.
        table.select.return_value.eq.return_value.is_.return_value.eq.return_value.limit.return_value.execute.return_value.data = []
        table.select.return_value.eq.return_value.is_.return_value.is_.return_value.or_.return_value.order.return_value.range.return_value.execute.return_value.data = [doc]
        client.storage.from_.return_value.download.return_value = payload

        settings = SimpleNamespace(
            supabase_documents_bucket="vault-docs",
            supabase_health_bucket="health-records",
            max_upload_bytes=10 * 1024 * 1024,
        )
        user = SimpleNamespace(id=owner, access_token="tok")
        response = MagicMock(headers={})

        with (
            patch("app.routers.documents.get_settings", return_value=settings),
            patch("app.services.document_extraction.get_settings", return_value=settings),
            patch("app.routers.documents.get_user_client", return_value=client),
            patch("app.routers.documents.owned_document", return_value=doc),
        ):
            result = find_duplicate(DuplicateLookup(sha256=digest, size=len(payload)), response, user)

        self.assertEqual(result, {"document_id": doc_id})
        client.storage.from_.assert_called_once_with("vault-docs")


if __name__ == "__main__":
    unittest.main()
