#!/usr/bin/env bash
# Early guard for the API tests (npm run test:db) in the job "database" and in scripts/test-db-plain.sh.
#
# The API tests (supabase/tests/log-meal.test.mjs, diary-flow.test.mjs, export.test.mjs) use days counted back from "today" in
# Europe/Vilnius and expect those days to be EMPTY. Every earlier step of the job runs against the same database, so a row left
# by one of them on a day inside that window makes a later test fail only when the calendar reaches that day (this happened:
# a fixed 2026-12-02 row of the JSON copy test broke the job from 2026-12-26).
#
# This script fails right away, with a readable list, if ANY not-deleted diary row has a day in [today-60, today+15].
# Run it after the SQL tests, the concurrency tests and the JSON copy test, and before `npm run test:db`.
# Rows of fixed test days must be far in the PAST (before every day the job can run on) or far in the future (2090), never "near now".
# Usage: scripts/check-api-test-days.sh "postgresql://..."   (a made-up/local database only; it only READS)
set -euo pipefail

url="${1:?usage: check-api-test-days.sh <database url>}"
before="${API_TEST_DAYS_BEFORE:-60}"
after="${API_TEST_DAYS_AFTER:-15}"
case "$before$after" in *[!0-9]*) echo "check-api-test-days: the day counts must be whole numbers" >&2; exit 2 ;; esac

today="$(psql -X -At -v ON_ERROR_STOP=1 "$url" -c "select public.vilnius_today()")"
count="$(psql -X -At -v ON_ERROR_STOP=1 "$url" -c "select count(*) from public.log_entries where deleted_at is null and local_date between public.vilnius_today() - $before and public.vilnius_today() + $after")"

if [ "$count" != "0" ]; then
  echo "check-api-test-days: $count diary row(s) lie on days the API tests treat as empty (today in Vilnius is $today; window = today-$before .. today+$after):" >&2
  psql -X -v ON_ERROR_STOP=1 "$url" -c "select id, user_id, local_date, name, method, created_at from public.log_entries where deleted_at is null and local_date between public.vilnius_today() - $before and public.vilnius_today() + $after order by local_date, created_at" >&2
  cat >&2 <<MSG

These rows were left by a step that ran BEFORE this one in the same database (the seed, a SQL test that does not roll back,
a concurrency script or scripts/test-json-copy.sh). Move that step's fixed dates out of the window (into the past, e.g. 2026-03-10,
or far ahead, e.g. 2090-01-01) or delete the rows when the step ends. Do not widen or remove this check.
MSG
  exit 1
fi
echo "check-api-test-days: ok (today in Vilnius is $today; no diary rows within -$before .. +$after days)"
