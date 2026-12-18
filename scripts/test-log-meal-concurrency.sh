#!/usr/bin/env bash
# Two log_meal calls with the SAME client_id and content that overlap in time (the first transaction stays open for
# a few seconds, the second starts while it is open). The second must wait for the first and then return the SAME row:
# exactly one row in the end, and the second call really did wait (so the test really was concurrent).
# Usage: scripts/test-log-meal-concurrency.sh DB_URL     (a database with the fictional seed; it cleans up after itself)
set -euo pipefail
url="${1:?DB_URL missing}"
work="$(mktemp -d)"
trap 'rm -rf "$work"; psql "$url" -X -q -c "delete from public.log_entries where client_id = '"'"'cafe0000-0000-4000-8000-000000000001'"'"'" >/dev/null 2>&1 || true' EXIT

user='aaaaaaaa-0000-4000-8000-000000000001'
food="$(psql "$url" -X -At -c "select id from public.reference_foods order by source_id limit 1")"
[ -n "$food" ] || { echo "Concurrency test: no reference food in the database" >&2; exit 1; }
call="select id from public.log_meal('cafe0000-0000-4000-8000-0000000000b1', '2090-02-01', 'pietus', 'manual',
  '[{\"client_id\":\"cafe0000-0000-4000-8000-000000000001\",\"reference_food_id\":\"$food\",\"confidence\":\"verified\",\"grams\":123}]')"
session() { # $1 = seconds to keep the transaction open after the call
  printf "begin;\nselect set_config('request.jwt.claims', '{\"sub\":\"%s\",\"role\":\"authenticated\"}', true);\nset local role authenticated;\n%s;\nselect pg_sleep(%s);\ncommit;\n" "$user" "$call" "$1"
}

session 3 | psql "$url" -X -At -v ON_ERROR_STOP=1 -f - > "$work/first.txt" 2> "$work/first.err" &
p1=$!
sleep 1
start="$(date +%s.%N)"
session 0 | psql "$url" -X -At -v ON_ERROR_STOP=1 -f - > "$work/second.txt" 2> "$work/second.err"
end="$(date +%s.%N)"
wait "$p1"

id1="$(grep -E '^[0-9a-f-]{36}$' "$work/first.txt" | head -1)"
id2="$(grep -E '^[0-9a-f-]{36}$' "$work/second.txt" | head -1)"
[ -n "$id1" ] && [ "$id1" = "$id2" ] || { echo "Concurrency test: the two calls did not return the same row ($id1 / $id2)" >&2; cat "$work"/*.err >&2; exit 1; }
n="$(psql "$url" -X -At -c "select count(*) from public.log_entries where client_id = 'cafe0000-0000-4000-8000-000000000001'")"
[ "$n" = 1 ] || { echo "Concurrency test: $n rows instead of 1" >&2; exit 1; }
waited="$(awk -v s="$start" -v e="$end" 'BEGIN { print (e - s >= 1.5) ? "yes" : "no" }')"
[ "$waited" = yes ] || { echo "Concurrency test: the second call did not wait for the first, so the test was not concurrent" >&2; exit 1; }
echo "Concurrency test: OK (one row; the second call waited for the first and returned the same row)"
