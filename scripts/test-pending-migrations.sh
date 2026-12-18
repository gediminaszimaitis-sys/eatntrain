#!/usr/bin/env bash
# Test of scripts/pending-migrations.sh on a throw-away database (made and dropped here).
# Usage: scripts/test-pending-migrations.sh ADMIN_DB_URL   (the address of a database named "postgres"; needs permission to create databases)
set -euo pipefail
admin="${1:?ADMIN_DB_URL missing}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
scratch="$(echo "$admin" | sed -E 's#/postgres(\?|$)#/pending_test\1#')"
[ "$scratch" != "$admin" ] || { echo "ADMIN_DB_URL must point to the database 'postgres'" >&2; exit 1; }
M="$(mktemp -d)"
trap 'psql "$admin" -X -q -c "drop database if exists pending_test" >/dev/null 2>&1 || true; rm -rf "$M"' EXIT
psql "$admin" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists pending_test" -c "create database pending_test"
q() { psql "$scratch" -X -q -v ON_ERROR_STOP=1 "$@"; }
pending() { MIGRATIONS_DIR="$M" "$ROOT/scripts/pending-migrations.sh" "$scratch" 2>"$M.err"; }
expect() { # name, expected output
  local got; got="$(pending)"
  [ "$got" = "$2" ] || { printf 'Pending test "%s" failed.\nexpected:\n%s\ngot:\n%s\n' "$1" "$2" "$got" >&2; exit 1; }
}

touch "$M/20260101000000_a.sql" "$M/20260102000000_b.sql" "$M/20260103000000_c_with_underscores.sql"
# 1. the table does not exist yet: everything is pending
expect "no table" $'20260101000000_a.sql\n20260102000000_b.sql\n20260103000000_c_with_underscores.sql'
# 2. the table exists and has two versions
q -c "create schema supabase_migrations" -c "create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text)"
q -c "insert into supabase_migrations.schema_migrations (version, name) values ('20260101000000', 'a'), ('20260102000000', 'b')"
expect "two applied" '20260103000000_c_with_underscores.sql'
# 3. everything applied: nothing printed
q -c "insert into supabase_migrations.schema_migrations (version, name) values ('20260103000000', 'c_with_underscores')"
expect "all applied" ''
# 4. a version only in the database is mentioned, but is not an error and not "pending"
q -c "insert into supabase_migrations.schema_migrations (version, name) values ('20260104000000', 'only_remote')"
expect "remote only" ''
grep -q '20260104000000' "$M.err" || { echo "Pending test: the remote-only version was not mentioned" >&2; exit 1; }
# 5. a version that is only a prefix of another one must not count as applied
touch "$M/2026010200000_short.sql"
expect "prefix" '2026010200000_short.sql'
# 6. a wrong address is an error, not "nothing pending"
if MIGRATIONS_DIR="$M" "$ROOT/scripts/pending-migrations.sh" "postgresql://nobody@127.0.0.1:1/none" >/dev/null 2>&1; then echo "Pending test: a broken address was accepted" >&2; exit 1; fi
rm -f "$M.err"
echo "Pending migrations test: OK"
