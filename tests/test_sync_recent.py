import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from src.connectors import shopify
from src.scheduler import sync_recent as mod

NOW = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)


class WindowTests(unittest.TestCase):
    def test_recent_fetch_still_looks_back_a_day(self):
        self.assertEqual(mod.window(False, NOW - timedelta(minutes=15), NOW), ("2026-10-28", "2026-12-25T12:00:00Z"))

    def test_outage_reaches_back_to_last_fetch(self):
        self.assertEqual(mod.window(False, NOW - timedelta(days=5), NOW)[1], "2026-12-21T11:00:00Z")

    def test_very_old_fetch_is_capped(self):
        self.assertEqual(mod.window(True, NOW - timedelta(days=90), NOW), ("2026-06-29", "2026-11-26T12:00:00Z"))


class QueryTests(unittest.TestCase):
    def test_fetch_filters_on_created_and_updated(self):
        page = {"orders": {"edges": [], "pageInfo": {"hasNextPage": False, "endCursor": None}}}
        with patch.object(shopify, "_post", return_value=page) as post:
            list(shopify.fetch_orders("s.myshopify.com", "t", "2026-10-28", "2026-12-25T12:00:00Z"))
        self.assertEqual(post.call_args.args[3]["queryFilter"],
                         "created_at:>='2026-10-28' AND updated_at:>='2026-12-25T12:00:00Z'")


class MainTests(unittest.TestCase):
    def test_one_failing_store_does_not_stop_the_others(self):
        stores = {"a": (False, None), "b": (False, None)}
        with patch.object(mod, "load_dotenv"), patch.object(mod.os.environ, "get", return_value="x"), \
             patch.object(mod.psycopg2, "connect", return_value=MagicMock()), \
             patch.object(mod, "connected_stores", return_value=stores), \
             patch.object(mod, "load_all", return_value=[{"client_id": "a"}, {"client_id": "b"}]), \
             patch.object(mod, "sync_store", side_effect=[RuntimeError("boom"), 2]) as sync, \
             patch.object(mod, "save_sync_failure_alert") as alert:
            self.assertEqual(mod.main(), 1)
        self.assertEqual(sync.call_count, 2)
        self.assertEqual(alert.call_args.args[1], "a")


if __name__ == "__main__":
    unittest.main()
