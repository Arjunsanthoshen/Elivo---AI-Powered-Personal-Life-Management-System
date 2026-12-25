import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from fastapi import HTTPException, Response
from pydantic import ValidationError

from app.core.supabase import AuthenticatedUser
from app.routers import notifications
from app.schemas.notifications import NotificationCreate

OWNER = str(uuid4())
OTHER = str(uuid4())
DOC_ID = str(uuid4())
OTHER_DOC = str(uuid4())


class NotificationDb:
    def __init__(self):
        self.rows = []
        self.documents = [
            {"id": DOC_ID, "owner_user_id": OWNER},
            {"id": OTHER_DOC, "owner_user_id": OTHER},
        ]

    def table(self, name):
        return NotificationQuery(self, name)


class NotificationQuery:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters = []
        self.is_null_fields = []
        self.action = "select"
        self.payload = None
        self.limit_n = None
        self.order_desc = False

    def select(self, *_):
        return self

    def eq(self, key, value):
        self.filters.append((key, value))
        return self

    def is_(self, key, value):
        if value == "null":
            self.is_null_fields.append(key)
        return self

    def order(self, _key, desc=False):
        self.order_desc = desc
        return self

    def limit(self, n):
        self.limit_n = n
        return self

    def insert(self, payload):
        self.action, self.payload = "insert", payload
        return self

    def update(self, payload):
        self.action, self.payload = "update", payload
        return self

    def delete(self):
        self.action = "delete"
        return self

    def execute(self):
        source = self.db.rows if self.name == "notifications" else self.db.documents
        selected = [
            row for row in source
            if all(row.get(k) == v for k, v in self.filters)
            and all(row.get(k) is None for k in self.is_null_fields)
        ]
        if self.action == "insert":
            for existing in source:
                if (existing.get("owner_user_id") == self.payload.get("owner_user_id")
                        and existing.get("event_key") == self.payload.get("event_key")):
                    err = Exception("duplicate key value violates unique constraint")
                    err.code = "23505"
                    raise err
            row = {
                "id": str(uuid4()),
                "read_at": None,
                "created_at": datetime.now(timezone.utc).isoformat(),
                **self.payload,
            }
            source.append(row)
            return type("Result", (), {"data": [row]})()
        if self.action == "update":
            for row in selected:
                row.update(self.payload)
            return type("Result", (), {"data": list(selected)})()
        if self.action == "delete":
            for row in list(selected):
                source.remove(row)
            return type("Result", (), {"data": list(selected)})()
        if self.order_desc:
            selected = list(reversed(selected))
        if self.limit_n is not None:
            selected = selected[:self.limit_n]
        return type("Result", (), {"data": selected})()


class NotificationsRouterTests(unittest.TestCase):
    def test_crud_dedupe_read_and_isolation(self):
        db = NotificationDb()
        user = AuthenticatedUser(id=OWNER, access_token="synthetic")
        other = AuthenticatedUser(id=OTHER, access_token="synthetic")

        payload = NotificationCreate(
            event_key=f"document_processing:{DOC_ID}:review_ready:run1",
            type="document_ready_for_review",
            title="Document ready for review",
            message="Your document has been analysed. Some information needs your review.",
            document_id=DOC_ID,
            action_label="Open Review",
            action_route="/documents/review",
        )
        with patch.object(notifications, "get_user_client", return_value=db):
            res1 = Response()
            created = notifications.create_notification(payload, res1, user)
            self.assertIsNone(created.read_at)

            # Duplicate event_key returns the existing row without duplicating.
            res2 = Response()
            duplicate = notifications.create_notification(payload, res2, user)
            self.assertEqual(duplicate.id, created.id)
            self.assertEqual(res2.status_code, 200)

            listing = notifications.list_notifications(Response(), user, limit=50)
            self.assertEqual(len(listing.items), 1)
            self.assertEqual(listing.unread_count, 1)

            # Another user cannot see, mark read, or delete owner's notification.
            other_listing = notifications.list_notifications(Response(), other, limit=50)
            self.assertEqual(other_listing.items, [])
            with self.assertRaises(HTTPException) as err:
                notifications.mark_notification_read(created.id, Response(), other)
            self.assertEqual(err.exception.status_code, 404)
            with self.assertRaises(HTTPException) as err2:
                notifications.delete_notification(created.id, other)
            self.assertEqual(err2.exception.status_code, 404)

            # Owner marks one read.
            marked = notifications.mark_notification_read(created.id, Response(), user)
            self.assertIsNotNone(marked.read_at)
            self.assertEqual(notifications.list_notifications(Response(), user, limit=50).unread_count, 0)

            # Second notification -> mark all read -> delete one -> clear all.
            second = notifications.create_notification(
                NotificationCreate(
                    event_key=f"document_processing:{DOC_ID}:failed:run2",
                    type="document_processing_failed",
                    title="Document processing failed",
                    message="We couldn't analyse your document. Please try again.",
                    document_id=DOC_ID,
                    action_label="Retry",
                    action_route="/documents/review",
                ),
                Response(),
                user,
            )
            self.assertEqual(notifications.list_notifications(Response(), user, limit=50).unread_count, 1)
            all_read = notifications.mark_all_notifications_read(Response(), user)
            self.assertEqual(all_read.unread_count, 0)
            self.assertTrue(all(item.read_at is not None for item in all_read.items))

            notifications.delete_notification(second.id, user)
            self.assertEqual(len(notifications.list_notifications(Response(), user, limit=50).items), 1)
            notifications.clear_notifications(user)
            self.assertEqual(len(notifications.list_notifications(Response(), user, limit=50).items), 0)

    def test_rejects_foreign_document_and_disallowed_route(self):
        db = NotificationDb()
        user = AuthenticatedUser(id=OWNER, access_token="synthetic")
        with patch.object(notifications, "get_user_client", return_value=db):
            with self.assertRaises(HTTPException) as err:
                notifications.create_notification(
                    NotificationCreate(
                        event_key="document_processing:x:started:1",
                        type="document_processing_started",
                        title="Document processing started",
                        message="Your document is being analysed.",
                        document_id=OTHER_DOC,
                        action_route="/documents/viewer",
                    ),
                    Response(),
                    user,
                )
            self.assertEqual(err.exception.status_code, 404)

        with self.assertRaises(ValidationError):
            NotificationCreate(
                event_key="bad:route",
                type="document_analyzed",
                title="Bad",
                message="Invalid route",
                action_route="https://evil.example",
            )

    def test_sql_grants_and_authenticated_rls_policies(self):
        sql = (Path(__file__).resolve().parents[1] / "sql" / "notifications.sql").read_text(encoding="utf-8").lower()
        self.assertIn("alter table public.notifications enable row level security;", sql)
        self.assertIn("revoke all on table public.notifications from public, anon;", sql)
        self.assertIn("grant select, insert, update, delete on table public.notifications to authenticated;", sql)
        for op in ("for select", "for insert", "for update", "for delete"):
            self.assertIn(f"{op}\n  to authenticated", sql)
        self.assertEqual(sql.count("owner_user_id = auth.uid()"), 5)

    def test_create_handles_concurrent_duplicate_23505_gracefully(self):
        db = NotificationDb()
        user = AuthenticatedUser(id=OWNER, access_token="synthetic")
        payload = NotificationCreate(
            event_key=f"document_processing:{DOC_ID}:review_ready:race",
            type="document_ready_for_review",
            title="Document ready for review",
            message="Your document has been analysed. Some information needs your review.",
            document_id=DOC_ID,
            action_label="Open Review",
            action_route="/documents/review",
        )
        with patch.object(notifications, "get_user_client", return_value=db):
            first = notifications.create_notification(payload, Response(), user)
            # Simulate a concurrent insert landing between _find_by_event_key and insert().
            with patch.object(notifications, "_find_by_event_key", side_effect=[None, db.rows[0]]):
                res = Response()
                replayed = notifications.create_notification(payload, res, user)
            self.assertEqual(res.status_code, 200)
            self.assertEqual(replayed.id, first.id)
            self.assertEqual(len(db.rows), 1)

    def test_mark_document_notifications_read_scopes_to_owner_and_document(self):
        db = NotificationDb()
        user = AuthenticatedUser(id=OWNER, access_token="synthetic")
        other = AuthenticatedUser(id=OTHER, access_token="synthetic")
        doc_two = str(uuid4())
        db.documents.append({"id": doc_two, "owner_user_id": OWNER})
        with patch.object(notifications, "get_user_client", return_value=db):
            n1 = notifications.create_notification(
                NotificationCreate(
                    event_key=f"document_processing:{DOC_ID}:review_ready:1",
                    type="document_ready_for_review",
                    title="Document ready for review",
                    message="Your document needs review.",
                    document_id=DOC_ID,
                    action_label="Open Review",
                    action_route="/documents/review",
                ),
                Response(),
                user,
            )
            n2 = notifications.create_notification(
                NotificationCreate(
                    event_key=f"document_processing:{doc_two}:review_ready:2",
                    type="document_ready_for_review",
                    title="Document ready for review",
                    message="Another document needs review.",
                    document_id=doc_two,
                    action_label="Open Review",
                    action_route="/documents/review",
                ),
                Response(),
                user,
            )
            # Another user cannot mark owner's document notifications as read.
            notifications.mark_document_notifications_read(DOC_ID, Response(), other)
            self.assertEqual(notifications.list_notifications(Response(), user, limit=50).unread_count, 2)

            # Completing review for DOC_ID marks only n1 read, leaving n2 unread.
            res = notifications.mark_document_notifications_read(DOC_ID, Response(), user)
            self.assertEqual(res.unread_count, 1)
            by_id = {item.id: item for item in res.items}
            self.assertIsNotNone(by_id[n1.id].read_at)
            self.assertIsNone(by_id[n2.id].read_at)

            # Calling again is idempotent.
            again = notifications.mark_document_notifications_read(DOC_ID, Response(), user)
            self.assertEqual(again.unread_count, 1)


if __name__ == "__main__":
    unittest.main()
