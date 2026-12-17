#!/usr/bin/env bash
# Prints one line per table: "table|rows|md5 of every column of every row", for all tables of the "public" schema
# and the people (auth.users: id, e-mail, password hash; auth.identities). Used by the backup/restore tests to prove a
# restore gives back the SAME values, not only the same number of rows. Read-only.
# Usage: scripts/db-fingerprint.sh DB_URL
set -euo pipefail
url="${1:?DB_URL missing}"

tables="$(psql "$url" -X -At -c "select format('%I.%I', schemaname, tablename) from pg_tables where schemaname = 'public' order by 1")"
{
  for t in $tables; do
    psql "$url" -X -At -c "select '$t', count(*), coalesce(md5(string_agg(x::text, E'\n' order by x::text)), 'empty') from $t x"
  done
  psql "$url" -X -At -c "select 'auth.users', count(*), coalesce(md5(string_agg(concat_ws(',', id, email, encrypted_password), E'\n' order by id)), 'empty') from auth.users"
  psql "$url" -X -At -c "select 'auth.identities', count(*), coalesce(md5(string_agg(concat_ws(',', id, user_id, provider_id, provider, identity_data::text), E'\n' order by id)), 'empty') from auth.identities"
}
