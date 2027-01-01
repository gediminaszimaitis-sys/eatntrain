#!/usr/bin/env bash
# Runs the migrations and supabase/tests/rls.sql on a throw-away plain Postgres (no Docker, no Supabase).
# For quick checks in places without Docker. The real check is the GitHub Actions job "database",
# which uses Supabase's own local stack. Needs Postgres server binaries (e.g. /usr/lib/postgresql/16/bin).
# Run as root or as a normal user; as root the server runs as the "postgres" user.
set -euo pipefail

BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}"
DIR="$(mktemp -d /var/tmp/eatntrain-pg.XXXXXX)"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUN=()
if [ "$(id -u)" = 0 ]; then chown postgres "$DIR"; RUN=(runuser -u postgres --); fi

cleanup() { "${RUN[@]}" "$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT

"${RUN[@]}" "$BIN/initdb" -D "$DIR/data" -A trust -U postgres -E UTF8 --locale=C.UTF-8 >/dev/null
"${RUN[@]}" "$BIN/pg_ctl" -D "$DIR/data" -o "-p 54999 -k $DIR -c listen_addresses=''" -l "$DIR/log" -w start >/dev/null

psql_() { PGHOST="$DIR" PGPORT=54999 psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }

psql_ -f "$ROOT/supabase/tests/support/plain-postgres.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do echo "migracija: $(basename "$f")"; psql_ -f "$f"; done
psql_ -f "$ROOT/supabase/tests/rls.sql"
psql_ -f "$ROOT/supabase/tests/model.sql"
psql_ -f "$ROOT/supabase/tests/usda.sql"
psql_ -f "$ROOT/supabase/tests/reference_foods_expand.sql"
psql_ -f "$ROOT/supabase/tests/reference_data_stage1.sql"
psql_ -f "$ROOT/supabase/tests/log_meal.sql"
psql_ -f "$ROOT/supabase/tests/ai_usage.sql"
psql_ -f "$ROOT/supabase/tests/targets.sql"
psql_ -f "$ROOT/supabase/tests/own_foods.sql"
psql_ -f "$ROOT/supabase/tests/off_foods.sql"
psql_ -f "$ROOT/supabase/tests/off_name_lt_auto.sql"
psql_ -f "$ROOT/supabase/tests/ai_kind_translate.sql"
psql_ -f "$ROOT/supabase/tests/move_barcode.sql"
psql_ -f "$ROOT/supabase/tests/copy_entries.sql"
psql_ -f "$ROOT/supabase/tests/copy_plan.sql"
psql_ -f "$ROOT/supabase/tests/recent_future.sql"
psql_ -f "$ROOT/supabase/tests/ml_unit.sql"
psql_ -f "$ROOT/supabase/tests/ml_log_meal.sql"
psql_ -f "$ROOT/supabase/tests/recipes_b1.sql"
psql_ -f "$ROOT/supabase/tests/text_log.sql"
psql_ -f "$ROOT/supabase/tests/recipes_b3.sql"
psql_ -f "$ROOT/supabase/tests/dish_group.sql"
psql_ -f "$ROOT/supabase/tests/composed_cap.sql"
psql_ -f "$ROOT/supabase/tests/log_meal_translated_name.sql"
psql_ -f "$ROOT/supabase/tests/measurements.sql"
psql_ -f "$ROOT/supabase/tests/health_import.sql"
psql_ -f "$ROOT/supabase/tests/grants.sql"
# The fictional seed must load on top of the migrations (the real check of it is on Supabase's own stack in CI).
psql_ -f "$ROOT/supabase/seed.sql"
# the SQL tests must also pass on top of the seed (that is how they run in CI)
psql_ -f "$ROOT/supabase/tests/rls.sql" >/dev/null
psql_ -f "$ROOT/supabase/tests/model.sql" >/dev/null
psql_ -f "$ROOT/supabase/tests/usda.sql" >/dev/null
psql_ -f "$ROOT/supabase/tests/log_meal.sql" >/dev/null
psql_ -f "$ROOT/supabase/tests/ai_usage.sql" >/dev/null
"$ROOT/scripts/test-log-meal-concurrency.sh" "postgresql://postgres@/postgres?host=$DIR&port=54999"
"$ROOT/scripts/test-ai-usage-concurrency.sh" "postgresql://postgres@/postgres?host=$DIR&port=54999"
"$ROOT/scripts/test-off-slot-concurrency.sh" "postgresql://postgres@/postgres?host=$DIR&port=54999"
"$ROOT/scripts/test-json-copy.sh" "postgresql://postgres@/postgres?host=$DIR&port=54999"
# same guard as in CI: nothing earlier may leave diary rows on the days the API tests (npm run test:db) treat as empty
"$ROOT/scripts/check-api-test-days.sh" "postgresql://postgres@/postgres?host=$DIR&port=54999"
psql_ -tA -c "select 'seed: ' || (select count(*) from auth.users) || ' naudotojai, ' || (select count(*) from public.profiles) || ' profiliai, ' || (select count(*) from public.targets) || ' tikslai'"

# Backup -> restore into a second EMPTY database, then compare every value. (The same check runs on Supabase's own
# stack in CI.)
export PATH="$BIN:$PATH"
export BACKUP_PASSPHRASE="test-only-made-up-passphrase-0123456789"
url() { echo "postgresql://postgres@/$1?host=$DIR&port=54999"; }
"${RUN[@]}" "$BIN/createdb" -h "$DIR" -p 54999 -U postgres restored
# the roles already exist (they belong to the whole server); everything else is created again here
PGHOST="$DIR" PGPORT=54999 psql -X -q -U postgres -d restored -f "$ROOT/supabase/tests/support/plain-postgres.sql" 2>&1 | grep -v "already exists" || true
for f in "$ROOT"/supabase/migrations/*.sql; do PGHOST="$DIR" PGPORT=54999 psql -X -q -v ON_ERROR_STOP=1 -U postgres -d restored -f "$f" >/dev/null; done
OUTDIR="$(mktemp -d)"; trap 'rm -rf "$OUTDIR"; cleanup' EXIT

# every table must have rows, otherwise the comparison would prove nothing for it
"$ROOT/scripts/db-fingerprint.sh" "$(url postgres)" > "$OUTDIR/before-all.txt"
for t in profiles targets foods reference_foods off_foods portions recipes recipe_items log_entries auth.users auth.identities; do
  case "$t" in auth.*) key="$t" ;; *) key="public.$t" ;; esac
  n="$(grep "^$key|" "$OUTDIR/before-all.txt" | cut -d'|' -f2)"
  [ "${n:-0}" -ge 1 ] || { echo "Backup test: the seed has no rows in $key" >&2; exit 1; }
done
# the seed has a deleted entry, an entry without grams and recipe items that are deleted
[ "$(psql -X -At "$(url postgres)" -c "select count(*) from public.log_entries where deleted_at is not null")" -ge 1 ]
[ "$(psql -X -At "$(url postgres)" -c "select count(*) from public.log_entries where grams is null")" -ge 1 ]

# An "old" entry whose stored value differs from what today's formula would give (as after a formula change):
# the restore must give it back as it was, not recalculate it.
psql -X -q -v ON_ERROR_STOP=1 "$(url postgres)" -c "
  alter table public.log_entries disable trigger log_entries_compute_totals;
  update public.log_entries set kcal = 111.111 where id = 'a1000000-0000-4000-8000-000000000004';
  alter table public.log_entries enable trigger log_entries_compute_totals;"
"$ROOT/scripts/db-fingerprint.sh" "$(url postgres)" > "$OUTDIR/before.txt"

"$ROOT/scripts/make-backup.sh" "$(url postgres)" "$OUTDIR/made"
cp "$OUTDIR"/made/eatntrain-*.tar.gpg "$OUTDIR/test.tar.gpg"
CONFIRM_RESTORE=yes "$ROOT/scripts/restore-backup.sh" "$OUTDIR/test.tar.gpg" "$(url restored)"
"$ROOT/scripts/db-fingerprint.sh" "$(url restored)" > "$OUTDIR/after.txt"
diff "$OUTDIR/before.txt" "$OUTDIR/after.txt" || { echo "Backup test: values differ after restore" >&2; exit 1; }
[ "$(psql -X -At "$(url restored)" -c "select kcal from public.log_entries where id = 'a1000000-0000-4000-8000-000000000004'")" = "111.111000" ] \
  || { echo "Backup test: the old entry was recalculated by the restore" >&2; exit 1; }

# a damaged file must not restore
head -c 200 "$OUTDIR/test.tar.gpg" > "$OUTDIR/cut.tar.gpg"
if CONFIRM_RESTORE=yes "$ROOT/scripts/restore-backup.sh" "$OUTDIR/cut.tar.gpg" "$(url restored)" >/dev/null 2>&1; then echo "Backup test: a cut file was accepted" >&2; exit 1; fi
# a wrong passphrase must not restore
if BACKUP_PASSPHRASE="wrong-passphrase-wrong-passphrase" CONFIRM_RESTORE=yes "$ROOT/scripts/restore-backup.sh" "$OUTDIR/test.tar.gpg" "$(url restored)" >/dev/null 2>&1; then echo "Backup test: a wrong passphrase was accepted" >&2; exit 1; fi
# restoring into a database that already has data must be refused
if CONFIRM_RESTORE=yes "$ROOT/scripts/restore-backup.sh" "$OUTDIR/test.tar.gpg" "$(url restored)" >/dev/null 2>&1; then echo "Backup test: restore into a non-empty database was accepted" >&2; exit 1; fi
# and without the explicit confirmation nothing happens
if "$ROOT/scripts/restore-backup.sh" "$OUTDIR/test.tar.gpg" "$(url restored)" >/dev/null 2>&1; then echo "Backup test: restore without confirmation was accepted" >&2; exit 1; fi
# Old backups: made before the USDA foods existed, or with only some of them. (The same script runs in CI.)
reset_restored() {
  PGHOST="$DIR" PGPORT=54999 psql -X -q -U postgres -d postgres -c "drop database restored" -c "create database restored"
  PGHOST="$DIR" PGPORT=54999 psql -X -q -U postgres -d restored -f "$ROOT/supabase/tests/support/plain-postgres.sql" 2>&1 | grep -v "already exists\|NOTICE" || true
  for f in "$ROOT"/supabase/migrations/*.sql; do PGHOST="$DIR" PGPORT=54999 psql -X -q -v ON_ERROR_STOP=1 -U postgres -d restored -f "$f" >/dev/null; done
}
export -f reset_restored
export DIR ROOT
RESET_DB=reset_restored "$ROOT/scripts/test-restore-usda.sh" "$(url restored)"
echo "Backup test: OK"
"$ROOT/scripts/test-pending-migrations.sh" "$(url postgres)"
