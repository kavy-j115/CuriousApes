# Data loss prevention strategy

Answers Shopify's data-protection question "Do you have a data loss prevention strategy?". It
covers both meanings: data **leaking** to people who should not have it, and data being **lost**.

## Data we hold

| Data | Where | Personal? |
|---|---|---|
| Customer name, email, phone | `customers` table; inside raw order JSON in `raw_shopify_orders` | Yes |
| Orders, products, sales figures | `orders`, `order_items`, report views | Linked to a customer ID only |
| Store tokens and API keys | Supabase Vault | Secret |
| Staff logins | Supabase Auth | Yes (staff) |

We hold no payment card data and request no address field from Shopify.

## Preventing leaks

1. **Minimum data.** Only name, email and phone are requested from Shopify's protected customer fields; Shopify scopes are read-only.
2. **No API path to customer data.** Since migration 043, the app's logged-in users (admin, user, client) cannot read `customers` or `raw_shopify_orders` through the Supabase API at all. Reports use aggregate views with no names, emails or phones.
3. **Roles and row-level security.** Every other table is limited by role and by assigned client (`has_client_access`).
4. **Logged staff access.** The only routes to customer-level data are the pipeline (automated, no human sees it) and staff tools (`scripts/export_segment_convertway.py`), which write to `data_access_log` who exported what, for which store, how many rows. Kept 90 days.
5. **Browser-only processing.** The Segments and Cleaning pages work on CSV files the user uploads; the file is processed in the browser and never sent to our server.
6. **Secrets.** In Vault or the Droplet env file (mode 600); never in git; `.env*` files are git-ignored.
7. **Transport and storage.** HTTPS only; database encrypted at rest by Supabase; backups encrypted with `age` before leaving the server.
8. **Exports by staff.** Customer lists leave our systems only for the store's own marketing, through the logged export script, sent to the store's team. Exported files are deleted after use.
9. **Erasure.** Shopify's `customers/redact` and `shop/redact` webhooks erase data; on uninstall Shopify revokes our token, so nothing more can be read.

## Preventing loss

See `docs/backups-and-data-protection.md`: nightly encrypted backups kept 30 days, failure
detection, quarterly restore test, recovery order. The source of truth for store data is Shopify
itself, so lost order data can also be re-fetched (bulk export, full history with `read_all_orders`).

## Separation of test and production

See `docs/test-and-production-data.md`: local development and tests use a separate Supabase
project with made-up data; production data stays in the production project.

## Review

Reviewed every six months and after any incident (`docs/security-incident-response.md`).
Last reviewed: [DATE] by [NAME].
