import json
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from src.connectors import shopify_token


def _bundle(expires_in_minutes):
    now = datetime.now(timezone.utc)
    return {
        "access_token": "old-access",
        "refresh_token": "old-refresh",
        "expires_at": (now + timedelta(minutes=expires_in_minutes)).isoformat(),
        "refresh_expires_at": (now + timedelta(days=80)).isoformat(),
    }


class RefreshTests(unittest.TestCase):
    def test_refresh_sends_grant_type_and_saves_new_pair(self):
        response = MagicMock(ok=True, status_code=200)
        response.json.return_value = {
            "access_token": "new-access", "refresh_token": "new-refresh",
            "expires_in": 3600, "refresh_token_expires_in": 7776000,
        }
        saved = {}
        with patch.object(shopify_token, "get_secret", side_effect=lambda conn, name: {"agency.shopify.client_id": "id", "agency.shopify.client_secret": "secret"}[name]), \
             patch.object(shopify_token, "set_secret", side_effect=lambda conn, name, value, desc: saved.update(name=name, value=value)), \
             patch.object(shopify_token.requests, "post", return_value=response) as post:
            out = shopify_token._refresh(object(), "store.shopify.access_token", "store.myshopify.com", _bundle(-5), datetime.now(timezone.utc))
        sent = post.call_args.kwargs["data"]
        self.assertEqual(sent["grant_type"], "refresh_token")
        self.assertEqual(sent["refresh_token"], "old-refresh")
        self.assertEqual(out["access_token"], "new-access")
        self.assertEqual(json.loads(saved["value"])["refresh_token"], "new-refresh")

    def test_fresh_token_is_not_refreshed(self):
        self.assertTrue(shopify_token._fresh(_bundle(30), datetime.now(timezone.utc)))
        self.assertFalse(shopify_token._fresh(_bundle(2), datetime.now(timezone.utc)))


if __name__ == "__main__":
    unittest.main()
