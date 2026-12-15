#!/usr/bin/env bash
# Nightly backup: the database (pg_dump custom format) and the document store, in one dated folder.
# Keeps BACKUP_KEEP_DAYS days (default 30). Copy BACKUP_DIR off the server (e.g. to S3 in me-central-1):
# a backup on the same disk as the database doesn't survive losing that disk.
#
#   DATABASE_URL=postgres://... STORAGE_DIR=/data/storage BACKUP_DIR=/backups ops/backup.sh
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is not set}"
: "${BACKUP_DIR:?BACKUP_DIR is not set}"
STORAGE_DIR="${STORAGE_DIR:-./storage}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"

stamp="$(TZ=Asia/Dubai date +%Y-%m-%dT%H%M)"
target="$BACKUP_DIR/lsre-$stamp"
partial="$target.partial"
mkdir -p "$partial"

# Only LSRE's own schema: on a hosted database (Supabase) the other schemas belong to the provider.
# Extensions are not in the dump; restore.sh creates them first.
pg_dump --format=custom --no-owner --no-privileges --schema=public --file="$partial/database.dump" "$DATABASE_URL"
if [ -d "$STORAGE_DIR" ]; then
  # Sensitive documents are already encrypted on disk; the key (DOCUMENT_ENCRYPTION_KEY) is NOT in the backup.
  tar -C "$STORAGE_DIR" -czf "$partial/storage.tar.gz" .
fi
( cd "$partial" && sha256sum ./* > SHA256SUMS )
mv "$partial" "$target"

find "$BACKUP_DIR" -maxdepth 1 -type d -name 'lsre-*' -mtime +"$KEEP_DAYS" -exec rm -rf {} +
echo "{\"job\":\"backup\",\"path\":\"$target\",\"bytes\":$(du -sb "$target" | cut -f1)}"
