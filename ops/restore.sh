#!/usr/bin/env bash
# Restores a backup folder made by ops/backup.sh into an EMPTY database and storage folder.
# It refuses to touch a database that already has tables, so it can't overwrite live data by mistake.
#
#   DATABASE_URL=postgres://.../lsre_restore STORAGE_DIR=/data/storage-restore ops/restore.sh /backups/lsre-2026-12-14T0200
set -euo pipefail

src="${1:?usage: ops/restore.sh <backup folder>}"
: "${DATABASE_URL:?DATABASE_URL is not set}"
STORAGE_DIR="${STORAGE_DIR:?STORAGE_DIR is not set}"

( cd "$src" && sha256sum --check --quiet SHA256SUMS )

tables="$(psql "$DATABASE_URL" -Atc "select count(*) from information_schema.tables where table_schema = 'public'")"
if [ "$tables" != "0" ]; then
  echo "Refusing to restore: the target database already has $tables tables. Use an empty database." >&2
  exit 1
fi
if [ -d "$STORAGE_DIR" ] && [ -n "$(ls -A "$STORAGE_DIR")" ]; then
  echo "Refusing to restore: $STORAGE_DIR is not empty." >&2
  exit 1
fi

# The dump holds the public schema only; the extensions it uses are created here (as in 0001/0002).
psql "$DATABASE_URL" -qc "create extension if not exists citext; create extension if not exists pg_trgm"
# Skip "CREATE SCHEMA public" (every database already has it), then restore the rest.
list="$(mktemp)"
pg_restore --list "$src/database.dump" | grep -v -E ' SCHEMA - public( |$)' > "$list"
pg_restore --no-owner --no-privileges --exit-on-error --use-list="$list" --dbname="$DATABASE_URL" "$src/database.dump"
rm -f "$list"
mkdir -p "$STORAGE_DIR"
if [ -f "$src/storage.tar.gz" ]; then tar -C "$STORAGE_DIR" -xzf "$src/storage.tar.gz"; fi
echo "Restored $src"
