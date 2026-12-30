import unittest
from unittest import mock

from src.connectors.readonly import require_read_only_graphql
from src.connectors.shopify import SHOP_TIMEZONE_QUERY
from src.ingestion import shop_timezone


class ShopTimezoneTest(unittest.TestCase):
    def run_refresh(self, **fetch):
        conn = mock.MagicMock()
        with mock.patch.object(shop_timezone, "fetch_shop_timezone", **fetch):
            shop_timezone.refresh_shop_timezone(conn, "c1", "x.myshopify.com", "t")
        return conn, conn.cursor.return_value.__enter__.return_value

    def test_saves_the_store_time_zone(self):
        conn, cur = self.run_refresh(return_value="America/Toronto")
        self.assertEqual(cur.execute.call_args[0][1], ("America/Toronto", "c1", "America/Toronto", "America/Toronto"))
        conn.commit.assert_called_once()

    def test_failure_does_not_stop_the_sync(self):
        conn, cur = self.run_refresh(side_effect=RuntimeError("503"))
        cur.execute.assert_not_called()
        conn.rollback.assert_called_once()

    def test_query_is_read_only(self):
        require_read_only_graphql(SHOP_TIMEZONE_QUERY)


if __name__ == "__main__":
    unittest.main()
