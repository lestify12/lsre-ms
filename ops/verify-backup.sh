#!/usr/bin/env bash
# Proves the latest backup can be restored: restores it into a throwaway database and folder, compares row
# counts of key tables with the live database, then drops them. Run weekly; a backup never restored is a hope.
#
#   DATABASE_URL=postgres://... ADMIN_DATABASE_URL=postgres://.../postgres BACKUP_DIR=/backups ops/verify-backup.sh
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is not set}"
: "${ADMIN_DATABASE_URL:?ADMIN_DATABASE_URL (a database the user can CREATE DATABASE from) is not set}"
: "${BACKUP_DIR:?BACKUP_DIR is not set}"
here="$(cd "$(dirname "$0")" && pwd)"

latest="$(find "$BACKUP_DIR" -maxdepth 1 -type d -name 'lsre-*' ! -name '*.partial' | sort | tail -1)"
[ -n "$latest" ] || { echo "No backups in $BACKUP_DIR" >&2; exit 1; }

check_db="lsre_restore_check_$$"
check_dir="$(mktemp -d)"
cleanup() {
  psql "$ADMIN_DATABASE_URL" -qc "drop database if exists $check_db" >/dev/null 2>&1 || true
  rm -rf "$check_dir"
}
trap cleanup EXIT

psql "$ADMIN_DATABASE_URL" -qc "create database $check_db"
check_url="$(echo "$ADMIN_DATABASE_URL" | sed -E "s#/[^/?]+(\?|$)#/$check_db\1#")"
DATABASE_URL="$check_url" STORAGE_DIR="$check_dir/storage" "$here/restore.sh" "$latest" >/dev/null

status=0
for t in users contacts leads listings deals deal_payments commissions documents audit_log; do
  restored="$(psql "$check_url" -Atc "select count(*) from $t")"
  live="$(psql "$DATABASE_URL" -Atc "select count(*) from $t")"
  # Live data may have grown since the backup; fewer rows than the backup would mean something was lost.
  if [ "$restored" -gt "$live" ]; then echo "  $t: backup has $restored rows, live has $live (rows deleted since?)"; fi
  if [ "$t" = "users" ] && [ "$restored" = "0" ]; then echo "  users: backup has no users" >&2; status=1; fi
done
docs_in_db="$(psql "$check_url" -Atc "select count(*) from documents")"
docs_on_disk="$(find "$check_dir/storage" -type f | wc -l)"
if [ "$docs_on_disk" -lt "$docs_in_db" ]; then echo "  storage: $docs_in_db documents in the database but $docs_on_disk files restored" >&2; status=1; fi
echo "{\"job\":\"verify-backup\",\"backup\":\"$latest\",\"ok\":$([ $status = 0 ] && echo true || echo false)}"
exit $status
