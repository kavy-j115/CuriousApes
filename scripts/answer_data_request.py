"""Answer a Shopify `customers/data_request`: collect what we hold for one customer into a JSON
file for the merchant. The access is recorded in data_access_log before anything is written.

Run with (shop domain and customer id come from the privacy_requests row):
venv/Scripts/python scripts/answer_data_request.py --shop example.myshopify.com --customer 1234567890
Set CURIOUSAPES_ACTOR=<your email> so the log names you rather than the OS user.
Send the file to the merchant, then delete it.
"""

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv
import psycopg2
import psycopg2.extras

from src.privacy.access_log import log_access

load_dotenv()

OUTPUT_DIR = Path(__file__).resolve().parent.parent / "reports" / "output" / "data_requests"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--shop", required=True, help="store domain, e.g. example.myshopify.com")
    parser.add_argument("--customer", required=True, help="Shopify customer id (number only)")
    args = parser.parse_args()

    conn = psycopg2.connect(os.environ["DATABASE_URL"])
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cur.execute("SELECT client_id FROM clients WHERE lower(shopify_store_domain) = lower(%s)", (args.shop,))
    row = cur.fetchone()
    if not row:
        sys.exit(f"No client with store domain {args.shop}")
    client_id = row["client_id"]

    cur.execute(
        "SELECT shopify_customer_id, email, phone, first_name, last_name, updated_at FROM customers "
        "WHERE client_id = %s AND shopify_customer_id = %s", (client_id, args.customer))
    customer = cur.fetchone()
    cur.execute(
        "SELECT o.shopify_order_id, o.created_at, o.total_price, o.financial_status "
        "FROM orders o WHERE o.client_id = %s AND o.customer_id = %s ORDER BY o.created_at",
        (client_id, args.customer))
    orders = cur.fetchall()

    log_access(conn, action="answer_data_request", client_id=client_id, obj="customers,orders",
               row_count=(1 if customer else 0) + len(orders), detail=f"customer {args.customer}")

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUTPUT_DIR / f"{client_id}_customer_{args.customer}.json"
    out.write_text(json.dumps({"store": args.shop, "customer": customer, "orders": orders}, indent=2, default=str),
                   encoding="utf-8")
    print(f"Wrote {out} ({len(orders)} orders). Send it to the merchant, then delete it.")
    conn.close()


if __name__ == "__main__":
    main()
