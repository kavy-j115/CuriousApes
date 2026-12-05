#!/usr/bin/env bash
# Nightly encrypted backup of the Supabase database to a private DigitalOcean Spaces bucket.
#
#   pg_dump (public + auth schemas)  ->  age encryption (public key only)  ->  Spaces
#
# The private key never lives on this server, so a stolen backup cannot be read.
# Backups older than KEEP_DAYS are deleted, which is what our privacy policy promises.
# Settings come from /etc/curiousapes-backup.env (see deploy/backup.env.example).
# Needs: postgresql-client (pg_dump, same major version as the Supabase database), age, rclone.
set -euo pipefail

ENV_FILE="${BACKUP_ENV_FILE:-/etc/curiousapes-backup.env}"
# shellcheck disable=SC1090
source "$ENV_FILE"

: "${DATABASE_URL:?}" "${AGE_RECIPIENT:?}" "${SPACES_KEY:?}" "${SPACES_SECRET:?}"
: "${SPACES_ENDPOINT:?}" "${SPACES_BUCKET:?}"
KEEP_DAYS="${KEEP_DAYS:-30}"
MIN_BYTES="${MIN_BYTES:-10000}"   # a dump smaller than this is treated as a failure

export RCLONE_CONFIG_SPACES_TYPE=s3
export RCLONE_CONFIG_SPACES_PROVIDER=DigitalOcean
export RCLONE_CONFIG_SPACES_ACCESS_KEY_ID="$SPACES_KEY"
export RCLONE_CONFIG_SPACES_SECRET_ACCESS_KEY="$SPACES_SECRET"
export RCLONE_CONFIG_SPACES_ENDPOINT="$SPACES_ENDPOINT"

log() { echo "backup: $*"; logger -t curiousapes-backup -- "$*" 2>/dev/null || true; }

exec 9>/var/lock/curiousapes-backup.lock
flock -n 9 || { log "another backup is running, exiting"; exit 0; }

STAMP="$(date -u +%Y-%m-%dT%H%M%SZ)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FILE="$TMP/curiousapes-$STAMP.dump.age"

log "dumping database"
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges \
  --schema=public --schema=auth | age -r "$AGE_RECIPIENT" > "$FILE"

SIZE="$(stat -c %s "$FILE")"
if [ "$SIZE" -lt "$MIN_BYTES" ]; then
  log "FAILED: backup is only $SIZE bytes"
  exit 1
fi

log "uploading $SIZE bytes"
rclone copyto "$FILE" "SPACES:$SPACES_BUCKET/db/$(basename "$FILE")"

REMOTE="$(rclone size --json "SPACES:$SPACES_BUCKET/db/$(basename "$FILE")" | grep -o '"bytes":[0-9]*' | cut -d: -f2)"
if [ "$REMOTE" != "$SIZE" ]; then
  log "FAILED: uploaded size $REMOTE differs from local size $SIZE"
  exit 1
fi

log "deleting backups older than $KEEP_DAYS days"
rclone delete "SPACES:$SPACES_BUCKET/db" --min-age "${KEEP_DAYS}d"

log "OK $(basename "$FILE")"
