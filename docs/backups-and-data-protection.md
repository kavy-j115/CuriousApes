# Backups and data-loss prevention

Written for Shopify's data-protection questions ("encrypt backups", "data loss prevention strategy").
Everything here must be true and working before those answers are set to Yes.

## What is protected, and how

| Risk | Control |
|---|---|
| Database lost or corrupted | Nightly backup at 04:30 UTC (after the 03:30 UTC pipeline) of the `public` and `auth` schemas, kept 30 days |
| Backup stolen | Encrypted on the Droplet with `age` before it leaves; only the public key is on the server; the private key is held offline by the owner. The Spaces bucket is private and DigitalOcean also encrypts it at rest |
| Backup silently failing | The script fails on a dump under 10 kB, or if the uploaded size differs, and logs to the journal (`journalctl -t curiousapes-backup`); the systemd unit shows failed |
| Backups kept forever | The script deletes backups older than 30 days (stated in the privacy policy) |
| Server lost | The app is rebuilt from git; secrets are re-entered (below); data is restored from the latest backup |

Not in the dump: Supabase **Vault** secrets (tokens, API keys). They are encrypted with a key that is
not part of the dump. After a restore into a new project, re-enter them with
`scripts/set_vault_secret.py` (Shopify tokens come back by reinstalling the app on each store).

## One-time setup on the Droplet

1. Make the key pair on **your own PC** (not the Droplet):
   `age-keygen -o curiousapes-backup-key.txt`. Keep that file offline (password manager or USB). Copy only the line starting `age1...` (the public key).
2. DigitalOcean: create a **private** Space (e.g. `curiousapes-backups`) and a Spaces access key.
3. On the Droplet:
   ```
   apt install -y age rclone postgresql-client
   cp /srv/curiousapes/deploy/backup.env.example /etc/curiousapes-backup.env
   nano /etc/curiousapes-backup.env        # fill in; chmod 600 it
   chmod 600 /etc/curiousapes-backup.env
   chmod +x /srv/curiousapes/deploy/backup_db.sh
   cp /srv/curiousapes/deploy/curiousapes-backup.{service,timer} /etc/systemd/system/
   systemctl daemon-reload
   systemctl enable --now curiousapes-backup.timer
   ```
   `pg_dump` must be the same major version as the Supabase database (check Supabase, Settings, Infrastructure). If the script says "server version mismatch", install a newer `postgresql-client-NN`.
   If the files were copied from Windows and fail with `\r` errors: `sed -i 's/\r$//' /srv/curiousapes/deploy/backup_db.sh`.
4. First run by hand and check it: `systemctl start curiousapes-backup.service`, then `journalctl -t curiousapes-backup -n 20`. The last line should be `OK curiousapes-...dump.age`.

## Restore test (do once, then every quarter)

On your PC, with the private key and a **scratch** Postgres (never the production database):

```
rclone ... copy the latest file from SPACES:<bucket>/db/
age -d -i curiousapes-backup-key.txt curiousapes-YYYY-MM-DDTHHMMSSZ.dump.age > restore.dump
createdb scratch
pg_restore --no-owner -d scratch restore.dump
psql scratch -c "select count(*) from public.clients"
```

Write the date and result of each test at the bottom of this file. A backup that was never restored is not proof.

## Recovery order if the server is lost

1. New Droplet, Caddy, app from git, env file (`SITE_URL`, `SHOPIFY_CLIENT_ID`, Supabase keys).
2. If Supabase is still up: nothing to restore. If it is lost: new project, apply `scripts/migrate.py`, `pg_restore` the latest dump, re-enter Vault secrets.
3. Point `app.curiousapes.in` at the new Droplet and confirm `/login`.

## Restore test log

| Date | Backup file | Result |
|---|---|---|
| (not yet done) | | |
