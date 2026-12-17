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
# The fictional seed must load on top of the migrations (the real check of it is on Supabase's own stack in CI).
psql_ -f "$ROOT/supabase/seed.sql"
psql_ -tA -c "select 'seed: ' || (select count(*) from auth.users) || ' naudotojai, ' || (select count(*) from public.profiles) || ' profiliai, ' || (select count(*) from public.targets) || ' tikslai'"
