#!/usr/bin/env bash
# Restores a backup made by scripts/backup-db.sh into an EMPTY database (a fresh Supabase project that has had
# the migrations applied and has no people yet). It refuses to touch a database that already has any data.
# Exception: the shared reference foods (USDA, Open Food Facts) and the shared USDA portions (portions without an owner,
# user_id is null). Migrations put the same foods and portions into every new project, and diary entries point at the
# foods by id, so the restore replaces them with the rows from the backup (same ids). Any portion that belongs to a
# person (user_id is not null) is NOT shared: it means the target has people's data, so the restore stops.
# A backup made before some of those foods were added does not have them: after the restore (and the row count check)
# the data migrations supabase/migrations/*_reference_data_*.sql are run again. They are written to be repeatable
# ("insert ... on conflict (source, source_id) do update"): missing foods come back, existing ones keep the id they have.
#
# Usage:  CONFIRM_RESTORE=yes BACKUP_PASSPHRASE=... scripts/restore-backup.sh BACKUP.tar.gpg DB_URL
set -euo pipefail

file="${1:?backup file missing}"
url="${2:?DB_URL missing}"
[ "${CONFIRM_RESTORE:-}" = "yes" ] || { echo "Set CONFIRM_RESTORE=yes to really restore into this database." >&2; exit 2; }
[ -n "${BACKUP_PASSPHRASE:-}" ] || { echo "BACKUP_PASSPHRASE is missing." >&2; exit 2; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$file" 3<<<"$BACKUP_PASSPHRASE" > "$work/backup.tar" \
  || { echo "Could not decrypt: wrong passphrase or damaged file." >&2; exit 1; }
tar -C "$work" -xf "$work/backup.tar"
pg_restore --list "$work/data.dump" >/dev/null

nonempty="$(psql "$url" -X -At -c "
  select string_agg(t, ', ') from (
    select format('%I.%I', schemaname, tablename) as t from pg_tables
    where schemaname = 'public' and tablename not in ('reference_foods', 'off_foods', 'portions', 'off_calls')
    union all select 'auth.users' union all select 'auth.identities'
  ) s
  where (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %s', t), false, true, '')))[1]::text <> '0'")"
if [ -n "$nonempty" ]; then
  echo "The target database is not empty (has data in: $nonempty). Restore only into a fresh project." >&2
  exit 1
fi

own_portions="$(psql "$url" -X -At -c "select count(*) from public.portions where user_id is not null")"
if [ "$own_portions" != "0" ]; then
  echo "The target database is not empty (has $own_portions portion(s) that belong to a person). Restore only into a fresh project." >&2
  exit 1
fi

echo "Restoring (old rows are put back exactly as they were, nothing is recalculated)..."
# One transaction. The first statement tells the trigger on log_entries not to recompute old rows
# (only the database owner role may use it; see supabase/migrations/20261218090000_food_model.sql).
{
  echo "set local eatntrain.restore = 'on';"
  # shared reference foods: only the ones put there by migrations; the backup brings them back with their old ids
  # (off_calls is the ring of 14 places that limits requests to Open Food Facts: it is filled by a migration, so it is emptied first)
  echo "delete from public.portions where user_id is null; delete from public.reference_foods; delete from public.off_foods; delete from public.off_calls;"
  pg_restore --data-only --no-owner --no-privileges -f - "$work/data.dump"
} | psql "$url" -X -q -1 -v ON_ERROR_STOP=1 -f - >/dev/null

echo "Comparing row counts with the manifest..."
fail=0
while read -r _ table count; do
  table="${table%:}"
  got="$(psql "$url" -X -At -c "select count(*) from $table")"
  if [ "$got" != "$count" ]; then echo "MISMATCH $table: backup $count, restored $got" >&2; fail=1; else echo "ok $table: $got"; fi
done < <(grep '^rows ' "$work/manifest.txt")
[ "$fail" = 0 ] || exit 1
echo "Row counts match the backup."

# Foods added by migrations after the backup was made (and a fresh copy of the rest of them).
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/../supabase/migrations" && pwd)"
shopt -s nullglob
for f in "$dir"/*_reference_data_*.sql; do
  echo "Running again (repeatable): $(basename "$f")"
  psql "$url" -X -q -1 -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done
echo "Restore finished."
