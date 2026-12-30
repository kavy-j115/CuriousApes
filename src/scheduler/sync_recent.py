"""Keep connected Shopify stores current between daily runs.

A timer on the Droplet runs this every 15 minutes. For each connected store whose first sync is
done, it fetches the orders created or changed since the last fetch and updates our database, so
a new, paid, fulfilled or refunded order shows up within minutes. It does not build reports,
send messages or call Meta/GA4 -- that stays with the daily run.

Read-only towards Shopify: it only fetches.
"""
import os
import sys
from datetime import date, datetime, timedelta, timezone

import psycopg2
from dotenv import load_dotenv

from src.analytics.alerts import save_sync_failure_alert
from src.config.clients import get_value, load_all
from src.connectors.shopify_token import get_shopify_access_token
from src.ingestion.shop_timezone import refresh_shop_timezone
from src.ingestion.shopify_orders import sync_orders
from src.transformations.shopify_orders import transform_orders

# Re-read at least this far back every time, so a missed tick or a slow write loses nothing.
MIN_LOOKBACK = timedelta(hours=24)


def connected_stores(conn) -> dict[str, tuple[bool, datetime | None]]:
    """Client id -> (may read all orders, when we last saved one of its orders)."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT c.client_id, COALESCE(c.all_orders_access, false),
                   (SELECT max(r.fetched_at) FROM raw_shopify_orders r WHERE r.client_id = c.client_id)
            FROM clients c
            WHERE c.sync_enabled
              AND c.paused_at IS NULL
              AND COALESCE(c.pending_approval, false) = false
              AND COALESCE(c.initial_sync_done, false) = true
              AND c.shopify_store_domain IS NOT NULL
              AND c.shopify_connected_at IS NOT NULL
            ORDER BY c.client_id;
            """
        )
        return {r[0]: (r[1], r[2]) for r in cur.fetchall()}


def window(all_orders: bool, last_fetched: datetime | None, now: datetime) -> tuple[str, str]:
    """(created_at floor, updated_at floor) for one store."""
    # Never older than what the first sync loaded, so an old order that changes today cannot
    # create a half-filled day far back in history.
    created = (now - timedelta(days=180 if all_orders else 59)).date().isoformat()
    since = now - MIN_LOOKBACK
    if last_fetched is not None:
        # After an outage, reach back to where we stopped (at most 30 days).
        since = max(min(since, last_fetched - timedelta(hours=1)), now - timedelta(days=30))
    return created, since.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sync_store(conn, config: dict, client_id: str, all_orders: bool, last_fetched: datetime | None) -> int:
    store_domain = get_value(config, "shopify", "store_domain")
    token = get_shopify_access_token(conn, config, client_id, store_domain)
    if not token:
        raise RuntimeError("no Shopify token is stored for this store")
    refresh_shop_timezone(conn, client_id, store_domain, token)
    started = datetime.now(timezone.utc) - timedelta(minutes=5)
    created, updated = window(all_orders, last_fetched, datetime.now(timezone.utc))
    count = sync_orders(conn, client_id, store_domain, token, created_at_min=created, updated_at_min=updated)
    if count:
        transform_orders(conn, client_id, started)
    return count


def main() -> int:
    load_dotenv()
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 1
    conn = psycopg2.connect(url)
    failed = 0
    try:
        stores = connected_stores(conn)
        configs = {c["client_id"]: c for c in load_all(conn)}
        for client_id, (all_orders, last_fetched) in stores.items():
            try:
                count = sync_store(conn, configs[client_id], client_id, all_orders, last_fetched)
                print(f"[OK] {client_id}: {count} new or changed orders")
            except Exception as e:  # one store failing never stops the others
                conn.rollback()
                failed += 1
                print(f"[FAIL] {client_id}: {e}")
                try:
                    save_sync_failure_alert(conn, client_id, date.today(), "Shopify sync", str(e)[:300])
                except Exception as alert_error:
                    conn.rollback()
                    print(f"[WARN] {client_id}: couldn't record the failure: {alert_error}")
    finally:
        conn.close()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
