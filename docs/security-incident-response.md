# Security incident response policy

Applies to CuriousApes (app.curiousapes.in), its database (Supabase), its server (DigitalOcean
Droplet) and every integration (Shopify, Meta, WhatsApp). Answers Shopify's data-protection
question "Do you have a security incident response policy?".

Review this every six months and whenever the people below change. Last reviewed: 2026-12-07.

## Roles

| Role | Who | Contact |
|---|---|---|
| Incident lead (decides, coordinates, signs off) | Kavy Jain | kavy@curiousapes.in |
| Technical responder (investigates, contains, fixes) | Kavy Jain | kavy@curiousapes.in |
| Backup if neither is reachable within 2 hours | Kavy Jain (single-person team; no separate backup yet) | kavy@curiousapes.in |

Anyone who suspects an incident tells the incident lead immediately, by phone. Do not wait to be sure.

## What counts as an incident

- Personal data (customer names, emails, phones, order details) seen, copied or changed by someone not allowed to.
- A leaked or exposed secret: database password, Supabase service key, Shopify client secret or token, Meta or WhatsApp token, GitHub or DigitalOcean credentials, the backup encryption key.
- Unknown logins or activity on the Droplet, Supabase, GitHub, DigitalOcean, Shopify Partner/Dev Dashboard or Meta.
- Malware, defacement, or the app serving content we did not deploy.
- Loss of data (deleted or corrupted tables) or a backup that cannot be restored.

## Steps

### 1. Detect and record (immediately)
Open a dated entry in the incident log at the bottom of this file: what was noticed, when, by whom.
Keep notes as you go: times, commands run, what was changed. Do not delete evidence (logs,
suspicious files) before copying them.

### 2. Contain (within 1 hour of confirming)
Pick what fits; do the cheap ones without hesitating:
- **Leaked secret:** rotate it at the provider, then store the new value (`scripts/set_vault_secret.py` for Vault, `/srv/curiousapes/web/.env.production` on the Droplet), restart `curiousapes-web`.
  - Supabase service key / DB password: Supabase dashboard, Settings, API / Database.
  - Shopify client secret: Dev Dashboard, Settings, Rotate.
  - Meta / WhatsApp tokens: Meta Business settings, system users.
- **Compromised account:** reset its password, sign it out (Supabase Auth, user, "sign out all sessions"), remove its client access, disable if unsure.
- **Compromised server:** take a DigitalOcean snapshot (evidence), then stop the web service (`systemctl stop curiousapes-web`) and the pipeline timer; rebuild from git on a new Droplet if the server cannot be trusted.
- **Data being pulled out:** pause syncing for affected clients (Clients page), revoke the access path.

### 3. Assess (within 24 hours)
- Which stores and how many customers are affected, which fields, which time window.
- Use the evidence: `data_access_log` table, `privacy_requests`, Caddy and `journalctl -u curiousapes-web` logs, Supabase logs, GitHub and DigitalOcean security logs.
- Decide whether personal data was actually exposed. If unsure, treat it as exposed.

### 4. Notify (without undue delay; within 72 hours of becoming aware at the latest)
If personal data of a store's customers was or may have been exposed:
- **Each affected merchant**: what happened, what data, what we did, what they should do. They decide on notifying their customers.
- **Shopify**: through the Partner/Dev Dashboard support channel, as Shopify's API terms require for incidents involving Shopify data.
- **Indian authority (CERT-In)**: cyber security incidents must be reported to CERT-In within 6 hours of noticing (incident@cert-in.org.in). The incident lead decides, with legal advice if needed.
- **Data Protection Board of India** and affected people, as required by the DPDP Act and its rules once in force.

### 5. Recover
Fix the cause, restore data from the latest encrypted backup if needed (`docs/backups-and-data-protection.md`),
confirm the app works, re-enable syncing, and keep watching the logs for a week.

### 6. Review (within 2 weeks)
Short write-up in the log below: cause, timeline, impact, what stops it happening again. Make the
changes (code, access, process) and note them here.

## Prevention already in place

- Read-only access to Shopify and Meta (no write scopes, enforced by `scripts/check_read_only.py` and a runtime guard).
- Secrets in Supabase Vault and the Droplet env file (mode 600), never in git.
- Row-level security and roles in the database; customer tables are not readable through the app's API.
- Personal-data access by staff is logged in `data_access_log` (kept 90 days).
- HTTPS only (Caddy); Droplet firewall allows 22/80/443 only.
- Encrypted nightly backups kept 30 days.

## Incident log

| Date opened | Summary | Lead | Notified | Closed | Review done |
|---|---|---|---|---|---|
| (none yet) | | | | | |
