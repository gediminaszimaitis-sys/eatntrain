#!/usr/bin/env bash
# Many requests to Open Food Facts at the SAME moment (many people, many codes), shared limit 10 a minute: exactly 10 get a place,
# the rest are refused with "global", and the ring still has its 14 places. Proves the place is taken atomically before OFF is called.
# Also: ONE person sending the same code 6 times at once gets exactly one place ("repeat" for the others).
# Usage: scripts/test-off-slot-concurrency.sh DB_URL     (it cleans up after itself)
set -euo pipefail
url="${1:?DB_URL missing}"
work="$(mktemp -d)"
ids=()
for i in $(seq 1 20); do ids+=("aa000000-0000-4000-8000-0000000001$(printf '%02d' "$i")"); done
cleanup() {
  rm -rf "$work"
  psql "$url" -X -q -c "update public.off_calls set user_id = null, barcode = null, called_at = '1970-01-01'" >/dev/null 2>&1 || true
  for u in "${ids[@]}"; do psql "$url" -X -q -c "delete from auth.users where id = '$u'" >/dev/null 2>&1 || true; done
}
trap cleanup EXIT
for n in "${!ids[@]}"; do
  psql "$url" -X -q -v ON_ERROR_STOP=1 -c "insert into auth.users (id, email) values ('${ids[$n]}', 'off-concurrency-$n@example.invalid')" >/dev/null
done
psql "$url" -X -q -v ON_ERROR_STOP=1 -c "update public.off_calls set user_id = null, barcode = null, called_at = '1970-01-01'" >/dev/null

run() { # $1 = user, $2 = code, $3 = output file
  printf "set role service_role;\nselect coalesce(public.off_take_slot('%s', '%s', 10, 14, 5) ->> 'reason', 'ok');\n" "$1" "$2" | psql "$url" -X -At -v ON_ERROR_STOP=1 -f - > "$3" 2>> "$work/errors.txt"
}
pids=()
for n in "${!ids[@]}"; do
  run "${ids[$n]}" "47700009$(printf '%05d' "$n")" "$work/d$n.txt" &
  pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
ok="$(cat "$work"/d*.txt | grep -c '^ok$' || true)"
glob="$(cat "$work"/d*.txt | grep -c '^global$' || true)"
rows="$(psql "$url" -X -At -c "select count(*) from public.off_calls")"
used="$(psql "$url" -X -At -c "select count(*) from public.off_calls where called_at > now() - interval '1 minute'")"
[ "$ok" = 10 ] && [ "$glob" = 10 ] && [ "$rows" = 14 ] && [ "$used" = 10 ] || { echo "OFF slot concurrency test: ok=$ok global=$glob rows=$rows used=$used (expected 10 / 10 / 14 / 10)" >&2; cat "$work/errors.txt" >&2; exit 1; }

psql "$url" -X -q -c "update public.off_calls set user_id = null, barcode = null, called_at = '1970-01-01'" >/dev/null
pids=()
for i in 1 2 3 4 5 6; do
  run "${ids[0]}" "4770000800001" "$work/s$i.txt" &
  pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
ok="$(cat "$work"/s*.txt | grep -c '^ok$' || true)"
rep="$(cat "$work"/s*.txt | grep -c '^repeat$' || true)"
used="$(psql "$url" -X -At -c "select count(*) from public.off_calls where called_at > now() - interval '1 minute'")"
[ "$ok" = 1 ] && [ "$rep" = 5 ] && [ "$used" = 1 ] || { echo "OFF slot concurrency test (same code): ok=$ok repeat=$rep used=$used (expected 1 / 5 / 1)" >&2; cat "$work/errors.txt" >&2; exit 1; }
echo "OFF slot concurrency test: OK (20 parallel requests: 10 places; 6 identical requests: 1 place)"
