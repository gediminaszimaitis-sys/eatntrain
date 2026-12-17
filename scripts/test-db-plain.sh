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

"${RUN[@]}" "$BIN/initdb" -D "$DIR/data" -A trust -U postgres >/dev/null
"${RUN[@]}" "$BIN/pg_ctl" -D "$DIR/data" -o "-p 54999 -k $DIR -c listen_addresses=''" -l "$DIR/log" -w start >/dev/null

psql_() { PGHOST="$DIR" PGPORT=54999 psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }

psql_ -f "$ROOT/supabase/tests/support/plain-postgres.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do echo "migracija: $(basename "$f")"; psql_ -f "$f"; done
psql_ -f "$ROOT/supabase/tests/rls.sql"
psql_ -f "$ROOT/supabase/tests/model.sql"
# The fictional seed must load on top of the migrations (the real check of it is on Supabase's own stack in CI).
psql_ -f "$ROOT/supabase/seed.sql"
psql_ -tA -c "select 'seed: ' || (select count(*) from auth.users) || ' naudotojai, ' || (select count(*) from public.profiles) || ' profiliai, ' || (select count(*) from public.targets) || ' tikslai'"

# Backup -> restore into a second EMPTY database, then compare. (The same check runs on Supabase's own stack in CI.)
export PATH="$BIN:$PATH"
export BACKUP_PASSPHRASE="test-only-made-up-passphrase-0123456789"
url() { echo "postgresql://postgres@/$1?host=$DIR&port=54999"; }
"${RUN[@]}" "$BIN/createdb" -h "$DIR" -p 54999 -U postgres restored
# the roles already exist (they belong to the whole server); everything else is created again here
PGHOST="$DIR" PGPORT=54999 psql -X -q -U postgres -d restored -f "$ROOT/supabase/tests/support/plain-postgres.sql" 2>&1 | grep -v "already exists" || true
for f in "$ROOT"/supabase/migrations/*.sql; do PGHOST="$DIR" PGPORT=54999 psql -X -q -v ON_ERROR_STOP=1 -U postgres -d restored -f "$f" >/dev/null; done
OUTDIR="$(mktemp -d)"; trap 'rm -rf "$OUTDIR"; cleanup' EXIT
"$ROOT/scripts/backup-db.sh" "$(url postgres)" "$OUTDIR/test.tar.gpg"
CONFIRM_RESTORE=yes "$ROOT/scripts/restore-backup.sh" "$OUTDIR/test.tar.gpg" "$(url restored)"
fingerprint() {
  psql -X -At "$(url "$1")" -c "
    select u.email, e.local_date, count(*), sum(e.kcal), sum(e.protein_g), count(e.kcal)
    from public.log_entries e join auth.users u on u.id = e.user_id
    where e.deleted_at is null group by 1, 2 order by 1, 2"
}
[ "$(fingerprint postgres)" = "$(fingerprint restored)" ] || { echo "Backup test: day sums differ after restore" >&2; exit 1; }
[ -n "$(fingerprint restored)" ] || { echo "Backup test: nothing to compare" >&2; exit 1; }
# a damaged file must not restore
head -c 200 "$OUTDIR/test.tar.gpg" > "$OUTDIR/cut.tar.gpg"
if CONFIRM_RESTORE=yes "$ROOT/scripts/restore-backup.sh" "$OUTDIR/cut.tar.gpg" "$(url restored)" >/dev/null 2>&1; then echo "Backup test: a cut file was accepted" >&2; exit 1; fi
# a wrong passphrase must not restore
if BACKUP_PASSPHRASE="wrong-passphrase-wrong-passphrase" CONFIRM_RESTORE=yes "$ROOT/scripts/restore-backup.sh" "$OUTDIR/test.tar.gpg" "$(url restored)" >/dev/null 2>&1; then echo "Backup test: a wrong passphrase was accepted" >&2; exit 1; fi
# restoring into a database that already has data must be refused
if CONFIRM_RESTORE=yes "$ROOT/scripts/restore-backup.sh" "$OUTDIR/test.tar.gpg" "$(url restored)" >/dev/null 2>&1; then echo "Backup test: restore into a non-empty database was accepted" >&2; exit 1; fi
# and without the explicit confirmation nothing happens
if "$ROOT/scripts/restore-backup.sh" "$OUTDIR/test.tar.gpg" "$(url restored)" >/dev/null 2>&1; then echo "Backup test: restore without confirmation was accepted" >&2; exit 1; fi
echo "Backup test: OK"
