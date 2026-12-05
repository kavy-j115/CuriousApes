# Separating test and production data

Answers Shopify's data-protection question "Do you separate test and production data?". It is only
true once every step below is done.

## The rule

| Environment | Database | Data in it |
|---|---|---|
| **Production** (app.curiousapes.in, the Droplet pipeline) | Supabase project `curiousapes` (the current one) | Real client stores only |
| **Development / tests** (your PC: `next dev`, scripts, experiments) | A second Supabase project, `curiousapes-dev` | Made-up data and the Shopify development store only |

- Production keys (`DATABASE_URL`, service-role key, Vault) exist only on the Droplet and in your password manager, never in a local `.env` used for development.
- No real customer data is ever copied into the dev project. A restore test (`docs/backups-and-data-protection.md`) uses a scratch database that is deleted straight after.
- Test clients, test users and the Shopify development store live only in the dev project.

## One-time setup

1. **Create the dev project.** Supabase dashboard, New project, name `curiousapes-dev`, same region as production. The free plan allows two projects.
2. **Apply the schema** from your PC with the dev connection string:
   ```
   set DATABASE_URL=<dev connection string>
   venv\Scripts\python scripts\migrate.py
   ```
   (PowerShell: `$env:DATABASE_URL="<dev connection string>"`.)
3. **Point local files at dev**:
   - repo-root `.env`: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` of the dev project.
   - `web/.env.local`: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` of the dev project; `SITE_URL=http://localhost:3000`.
   - Store dev secrets in the dev project's Vault (`scripts/set_vault_secret.py` with the dev `DATABASE_URL`).
4. **Create a dev admin login** in the dev project (Authentication, Add user) and its `user_profiles` row.
5. **Load test data into dev** with the existing dev-store scripts (`scripts/sync_shopify_dev_store.py`, `scripts/transform_shopify_dev_store.py`) pointed at the dev project.
6. **Remove test data from production.** Needs the owner's explicit go-ahead because it deletes data:
   - test client(s) such as `dev_test` / the Dev/Test store: Clients page, Delete (runs `delete_client_completely`);
   - test logins such as "Test User", `test@gmail.com`, `abc`: Users page, then Supabase Authentication.
7. **Check**: production has only real clients and real staff logins; `next dev` on your PC shows only test data.

## Done when

- [ ] Dev project created and migrated
- [ ] Local `.env` and `web/.env.local` point at dev (no production keys on the PC's dev files)
- [ ] Test clients and test logins removed from production
- [ ] Shopify development store connected to dev only

Then the Shopify answer can be Yes.
