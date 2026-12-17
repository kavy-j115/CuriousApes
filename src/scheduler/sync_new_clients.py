"""Start the first sync for newly approved clients without waiting for the daily run.

A timer on the Droplet runs this every 2 minutes. It looks for clients that are approved, not
paused, have Sync switched on, and have not finished their first sync, then runs the normal
pipeline for just those clients through run-pipeline.sh (same lock as the daily run, so two runs
never overlap). A failing client is retried at most once an hour, so a broken store cannot hammer
Shopify every 2 minutes.

Read-only towards Shopify/Meta: the pipeline only fetches; this script only reads our own database.
"""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import psycopg2
from dotenv import load_dotenv

RETRY_AFTER_SECONDS = 3600
STATE_FILE = Path("/tmp/curiousapes-newclients-attempts.json")
LAUNCHER = Path(__file__).resolve().parents[2] / "run-pipeline.sh"


def pending_clients(conn) -> dict[str, float]:
    """Client id -> when its Shopify token was last saved (epoch seconds, 0 if none)."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT client_id, COALESCE(EXTRACT(EPOCH FROM shopify_connected_at), 0) FROM clients
            WHERE sync_enabled
              AND paused_at IS NULL
              AND COALESCE(pending_approval, false) = false
              AND COALESCE(initial_sync_done, false) = false
              -- A Shopify store's row exists from the moment the install starts, but its token only
              -- arrives when the merchant finishes approving. Syncing before that fails and the
              -- hourly retry limit would then delay the real first sync until the token had expired.
              AND (shopify_store_domain IS NULL OR shopify_connected_at IS NOT NULL)
            ORDER BY client_id;
            """
        )
        return {r[0]: float(r[1]) for r in cur.fetchall()}


def main() -> int:
    load_dotenv()
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 1
    conn = psycopg2.connect(url)
    try:
        ids = pending_clients(conn)
    finally:
        conn.close()
    if not ids:
        return 0

    try:
        attempts = json.loads(STATE_FILE.read_text())
    except Exception:
        attempts = {}
    now = time.time()
    # Due when the hourly limit has passed, or when the merchant (re)installed since the last try:
    # a reinstall brings a fresh token, so waiting out the old failure's hour would only delay it.
    due = [c for c, connected in ids.items() if now - attempts.get(c, 0) >= RETRY_AFTER_SECONDS or connected > attempts.get(c, 0)]
    if not due:
        return 0
    for c in due:
        attempts[c] = now
    STATE_FILE.write_text(json.dumps(attempts))

    print(f"First sync for: {', '.join(due)}")
    return subprocess.call([str(LAUNCHER), "--client", ",".join(due)])


if __name__ == "__main__":
    sys.exit(main())
