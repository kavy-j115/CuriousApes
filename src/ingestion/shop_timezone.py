"""Keep a client's time zone equal to its Shopify store's.

Every "which day was this order" and "what is today" answer comes from clients.timezone, so it has
to match the store's admin. Reading it is optional to a sync: a failure is printed and the sync
goes on with the time zone already saved.
"""
from src.connectors.shopify import fetch_shop_timezone


def refresh_shop_timezone(conn, client_id: str, store_domain: str, access_token: str) -> None:
    try:
        zone = fetch_shop_timezone(store_domain, access_token)
        if not zone:
            return
        with conn.cursor() as cur:
            # Saved only if the database knows the name, so a view can never fail on it.
            cur.execute(
                """
                UPDATE clients SET timezone = %s
                WHERE client_id = %s AND timezone IS DISTINCT FROM %s
                  AND EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = %s);
                """,
                (zone, client_id, zone, zone),
            )
        conn.commit()
    except Exception as e:
        conn.rollback()
        print(f"  [WARN] {client_id}: couldn't read the store's time zone: {e}")
