# Shopify public app (one app for every store)

A custom-distribution app belongs to ONE store, which is why each new client store needed its own
app. A **public** app is one app that any store can install, so adding a client no longer needs a
new app in the Shopify Dev Dashboard. It needs Shopify's App Store review.

## What the code already does (built, tested without Shopify)

| Piece | Where |
|---|---|
| Install: authorize -> callback -> token stored in Vault | `web/src/app/api/shopify/install`, `.../callback` |
| **Expiring tokens** (access token ~1 h + refresh token ~90 days that rotates on every refresh) | callback stores a JSON pair when `SHOPIFY_EXPIRING_TOKENS=1`; `src/connectors/shopify_token.py` refreshes it in the pipeline, saves the new pair first, and takes a database lock so two runs never refresh the same store together |
| Plain (non-expiring) tokens of today's custom apps keep working unchanged | same module: a secret that is not JSON is returned as is |
| **Privacy webhooks** `customers/data_request`, `customers/redact`, `shop/redact` | `web/src/app/api/shopify/webhooks/route.ts` (HMAC-checked) |
| `app/uninstalled` -> the client is paused (sync off, data kept) | same route; handler present but the topic is **not subscribed** (see below) |
| Erasing a customer / a store | `redact_shopify_customer()` and `delete_client_completely()` (migrations 039, 029); log in table `privacy_requests` |
| Public pages the listing links to | `/privacy`, `/terms`, `/support` (drafts: have them reviewed before submitting) |

Nothing here writes to Shopify. The only non-read call is the OAuth token exchange (install and
refresh), which `scripts/check_read_only.py` lists explicitly.

## Embedded app home and any-store install (added after reading Shopify's App Store requirements)

Shopify requires every App Store app to have a UI merchants can open in the admin (2.1.3), App Bridge
(2.2.3), immediate OAuth after install (2.3.2) and a redirect to the app UI afterwards (2.3.3).

- **App URL stays `<site>/api/shopify/install`.** Opened by Shopify for an install it verifies the
  signature, creates an ACTIVE client for a store it has not seen (sync on; the 2-minute new-store timer
  starts its first sync, no approval step, per Shopify review 2.1.1) and starts OAuth. Opened inside the admin
  (`embedded=1` / `id_token`) it forwards to the app home.
- **App home `<site>/shopify-app`**: a plain HTML page whose first script is Shopify's app-bridge.js. It
  trusts only a valid Shopify session token (JWT signed with the client secret, right audience, not
  expired) or a signed query string. Not installed -> breaks out of the frame to the authorize page;
  installed -> status, what is read, how to disconnect, links to privacy/terms/support.
- After approving access the store lands on `https://admin.shopify.com/store/<handle>/apps/<client id>`.
- A store that uninstalled and installs again is un-paused and resumes syncing, with the days away backfilled (only if it was
  paused as `shopify_uninstalled`, which needs the `app/uninstalled` webhook; see the next note).
- **`app/uninstalled` is not subscribed.** With the legacy install flow the app config only accepts the three
  compliance topics, and registering it through the API would be a Shopify write. So an uninstall does not pause
  the client by itself: Shopify revokes the token, later syncs fail with an error, and `shop/redact` erases the
  store 48 hours after uninstall. Do NOT make the pipeline auto-pause on an HTTP 401: the Dev Dashboard IP
  allowlist can also cause one when a run starts from a non-allowed machine. An admin pauses a store by hand if needed.
- In the Dev Dashboard / Partner Dashboard: tick **Embed app in Shopify admin**.

## What you do in Shopify (not something code can do)

1. **Dev Dashboard -> Create app** (new app named "CuriousApes", the same as in the listing), choose **Public distribution**.
2. **URLs**
   - App URL: `<site>/api/shopify/install`
   - Allowed redirection URL: `<site>/api/shopify/callback`
   - Use the legacy install flow (authorization code grant).
3. **Scopes**: the full read-only list, identical to `DEFAULT_SCOPES` in `web/src/lib/shopifyConfig.ts`
   (orders, draft orders, fulfillments, returns, customers and their events, products, inventory,
   locations, publications, markets, reports, analytics, marketing events, discounts, gift cards,
   shipping, Shopify Payments payouts). **No `write_*` scope ever** (`scripts/check_read_only.py` fails
   if one appears). Drop any scope the dashboard picker rejects, from both places. Request **protected
   customer data** access (names, emails, phones). For `read_all_orders` see the next section: do NOT
   put it in the app version until Shopify has approved it, or creating the version fails.
4. **Webhooks** (set in the app's configuration, not through the API):
   - Compliance: `customers/data_request`, `customers/redact`, `shop/redact` -> `<site>/api/shopify/webhooks`
   - `app/uninstalled`: not possible in the app config with the legacy install flow (see the note under "Embedded app"); skip it
5. **Listing**: name, description, icon, screenshots, **privacy policy URL** `<site>/privacy`, support
   URL `<site>/support`, emergency developer contact, and a **screencast** of installing and using it.
6. **Submit for review** and answer the reviewer. Public apps must use expiring tokens (required for
   new public apps since 1 April 2026), which is why that support was built first.

## Orders older than 60 days (`read_all_orders`)

Without this scope Shopify lets an app read only the **last 60 days** of orders. With it, any age, so a
new client can be backfilled for months or years through the bulk export.

1. Create the app with the four scopes above first.
2. Dashboard -> your app -> **API access requests** -> the "Read all orders scope" card -> **Request
   access**. Describe the app and why: reporting, retention analysis and customer segments for the
   store's marketing agency, which need the full order history.
3. **Wait for Shopify's approval.** Declaring the scope before approval makes creating an app version
   fail with an `app_access` error.
4. When approved: add `read_all_orders` (together with `read_orders`) in a new app version, release it,
   and set `SHOPIFY_SCOPES=read_orders,read_customers,read_products,read_reports,read_all_orders`
   in `web/.env.local` and the Droplet's env so the install link asks for it.
5. A store that installed earlier does NOT get the new scope by itself: it has to approve the updated
   app (reinstall through the install link).

What the code does with it: at install, Shopify's answer lists the scopes granted; the callback sets
`clients.all_orders_access` (migration 040). For such a client the "Sync now" pop-up offers up to 5
years back (presets for 6 months, a year and everything) and the pipeline's history limit rises from
60 days to 1,825. Clients without the scope stay at 60 days exactly as before.

## Settings to change once the public app exists

| What | Where |
|---|---|
| New app's client ID | `SHOPIFY_CLIENT_ID` in `web/.env.local` and the Droplet's env |
| New app's client secret | `venv/Scripts/python scripts/set_vault_secret.py agency.shopify.client_secret` (hidden prompt) |
| New app's client ID for the pipeline's refresh | `venv/Scripts/python scripts/set_vault_secret.py agency.shopify.client_id` |
| Turn on expiring tokens | `SHOPIFY_EXPIRING_TOKENS=1` in `web/.env.local` and the Droplet's env |
| Public contact address on the policy pages | `NEXT_PUBLIC_SUPPORT_EMAIL` |

The stores already connected through their own custom apps keep their stored tokens and keep working.
A store is only moved to the public app when it is reinstalled through it.

## Open questions for the review

- **Embedded app:** Shopify may expect an App Store app to open inside the Shopify admin. Ours has no
  merchant screen yet. If the reviewer asks, the install route can show a small "connected" page
  inside the admin (that is a new, separate piece of work).
- **Who may install:** today the install route only accepts a store an admin has already added as a
  client ("Store not registered" otherwise). A reviewer installing on a test store would hit that.
  Options: auto-create a pending client (sync off until an admin approves), or keep the agency-only
  model and share the install link directly.
- **Listing visibility:** whether Shopify allows an unlisted public app (installed by link, not
  searchable) was not confirmed from its documentation.

## Merchant sign-up and client logins (2026-12-05)

- A store that installs from the App Store becomes a client "pending approval" (sync off). When the
  merchant opens the app inside the Shopify admin (`/shopify-app`) and the store has no client login yet,
  the page shows **Create your dashboard login**: brand name, email, password. The POST to `/shopify-app`
  is trusted only with a valid Shopify session token for that store. It creates a `client` login for
  this one store with the password the merchant chose (no forced change) and renames the client to the
  brand. **Syncing still waits for an admin to click Approve** on the Clients page.
- Adding a client by hand on the Clients page works as before (with or without a login email).
- Any client without a login shows **Create login** on its row (email -> temporary password shown once).
  Use it for the `demo-store` reviewer login given to Shopify's review.
