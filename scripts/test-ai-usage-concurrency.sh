#!/usr/bin/env bash
# Many AI requests of the SAME person at the same moment, daily limit 3: exactly 3 get a place ("go"), the rest are
# "day_limit", and the table holds exactly 3 rows. Proves the place is reserved atomically before the AI is called.
# Also: the SAME request id sent 6 times at once makes exactly one "go" and one row.
# Usage: scripts/test-ai-usage-concurrency.sh DB_URL     (it cleans up after itself)
set -euo pipefail
url="${1:?DB_URL missing}"
work="$(mktemp -d)"
user='aa000000-0000-4000-8000-0000000000c1'
cleanup() { rm -rf "$work"; psql "$url" -X -q -c "delete from public.ai_usage where user_id = '$user'; delete from auth.users where id = '$user'" >/dev/null 2>&1 || true; }
trap cleanup EXIT
psql "$url" -X -q -v ON_ERROR_STOP=1 -c "insert into auth.users (id, email) values ('$user', 'ai-concurrency@example.invalid')" >/dev/null

run() { # $1 = request id, $2 = output file
  printf "set role service_role;\nselect public.ai_reserve('%s', '%s', 3, 100, 'model-x') ->> 'state';\n" "$user" "$1" | psql "$url" -X -At -v ON_ERROR_STOP=1 -f - > "$2" 2>> "$work/errors.txt"
}
pids=()
for i in 1 2 3 4 5 6 7 8 9 10; do
  run "ccc00000-0000-4000-8000-0000000000$(printf '%02d' "$i")" "$work/d$i.txt" &
  pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
go="$(cat "$work"/d*.txt | grep -c '^go$' || true)"
lim="$(cat "$work"/d*.txt | grep -c '^day_limit$' || true)"
rows="$(psql "$url" -X -At -c "select count(*) from public.ai_usage where user_id = '$user'")"
[ "$go" = 3 ] && [ "$lim" = 7 ] && [ "$rows" = 3 ] || { echo "AI usage concurrency test: go=$go day_limit=$lim rows=$rows (expected 3 / 7 / 3)" >&2; cat "$work/errors.txt" >&2; exit 1; }

psql "$url" -X -q -c "delete from public.ai_usage where user_id = '$user'" >/dev/null
pids=()
for i in 1 2 3 4 5 6; do
  run "ccc00000-0000-4000-8000-0000000000ff" "$work/s$i.txt" &
  pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
go="$(cat "$work"/s*.txt | grep -c '^go$' || true)"
running="$(cat "$work"/s*.txt | grep -c '^running$' || true)"
rows="$(psql "$url" -X -At -c "select count(*) from public.ai_usage where user_id = '$user'")"
[ "$go" = 1 ] && [ "$running" = 5 ] && [ "$rows" = 1 ] || { echo "AI usage concurrency test (same id): go=$go running=$running rows=$rows (expected 1 / 5 / 1)" >&2; cat "$work/errors.txt" >&2; exit 1; }
echo "AI usage concurrency test: OK (10 parallel requests: 3 places; 6 identical requests: 1 AI call)"
