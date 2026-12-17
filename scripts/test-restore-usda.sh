#!/usr/bin/env bash
# Restore from an OLDER backup: the shared USDA foods must all be there afterwards, and nothing of the diary may change.
#  1. a backup made before the USDA migration (no USDA rows at all),
#  2. a backup that has only some of the USDA rows and a diary entry pointing at one of them.
# Each is restored into a fresh database (migrations applied, so all USDA rows exist there with new ids).
# Usage: BACKUP_PASSPHRASE=... RESET_DB='command that makes a fresh migrated empty database' scripts/test-restore-usda.sh DB_URL
# DB_URL is a database that already holds the fictional seed and all USDA rows; RESET_DB must give the same URL a fresh one.
set -euo pipefail

url="${1:?DB_URL missing}"
: "${RESET_DB:?RESET_DB missing}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE missing}"
root="$(cd "$(dirname "$0")/.." && pwd)"
batch=5d1a0000-0000-4000-8000-000000000001
total=$(( $(wc -l < "$root/data/usda/foods.csv") - 1 ))
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

q() { psql "$url" -X -At -c "$1"; }
ref_hash() { q "select count(*) || '|' || coalesce(md5(string_agg((to_jsonb(f) - 'id' - 'imported_at')::text, E'\n' order by source_id)), 'empty') from public.reference_foods f where import_batch = '$batch'"; }
other_hash() { "$root/scripts/db-fingerprint.sh" "$url" | grep -v '^public.reference_foods|'; }
fail() { echo "Old backup test: $*" >&2; exit 1; }
fresh_and_restore() {
  eval "$RESET_DB" >/dev/null
  [ "$(q "select count(*) from public.reference_foods where import_batch = '$batch'")" = "$total" ] || fail "the fresh database has not got all $total USDA foods from the migrations"
  [ "$(q 'select count(*) from public.log_entries')" = 0 ] || fail "the fresh database is not empty"
  CONFIRM_RESTORE=yes "$root/scripts/restore-backup.sh" "$1" "$url" >/dev/null
}

[ "$(q "select count(*) from public.reference_foods where import_batch = '$batch'")" = "$total" ] || fail "start with all $total USDA foods"
ref_before="$(ref_hash)"
other_before="$(other_hash)"
foreign_before="$(q "select count(*) from public.reference_foods where import_batch <> '$batch'")"

# 1. a backup made before the USDA migration: the USDA rows are not in it
q "delete from public.reference_foods where import_batch = '$batch'" >/dev/null
"$root/scripts/make-backup.sh" "$url" "$work/old" >/dev/null
fresh_and_restore "$work"/old/*.tar.gpg
[ "$(ref_hash)" = "$ref_before" ] || fail "scenario 1: the USDA foods are not all back with the same values"
[ "$(other_hash)" = "$other_before" ] || fail "scenario 1: the diary or other tables changed"
[ "$(q "select count(*) from public.reference_foods where import_batch <> '$batch'")" = "$foreign_before" ] || fail "scenario 1: the other reference foods changed"

# 2. a backup that has half of the USDA rows and a diary entry that points at one of them (mozzarella, FDC 170845)
q "insert into public.log_entries (user_id, client_id, local_date, meal, name, reference_food_id, confidence, method, grams, kcal_per100)
   select 'aaaaaaaa-0000-4000-8000-000000000001', 'b1a1a1a1-0000-4000-8000-000000000099', '2027-05-11', 'pusryciai', f.name, f.id, 'verified', 'manual', 30, f.kcal_per100
   from public.reference_foods f where f.source_id = '170845'" >/dev/null
q "delete from public.reference_foods where id in (
     select id from (select id, source_id, row_number() over (order by source_id) as rn from public.reference_foods where import_batch = '$batch') x
     where rn % 2 = 0 and source_id <> '170845')" >/dev/null
kept="$(q "select string_agg(id::text, ',' order by id) from public.reference_foods where import_batch = '$batch'")"
kept_n="$(q "select count(*) from public.reference_foods where import_batch = '$batch'")"
[ "$kept_n" -gt 20 ] && [ "$kept_n" -lt "$total" ] || fail "scenario 2: the partial backup is not partial ($kept_n of $total)"
linked_before="$(q "select reference_food_id from public.log_entries where client_id = 'b1a1a1a1-0000-4000-8000-000000000099'")"
other_before2="$(other_hash)"
rm -rf "$work/old"
"$root/scripts/make-backup.sh" "$url" "$work/part" >/dev/null
fresh_and_restore "$work"/part/*.tar.gpg
[ "$(ref_hash)" = "$ref_before" ] || fail "scenario 2: the USDA foods are not all back with the same values"
[ "$(other_hash)" = "$other_before2" ] || fail "scenario 2: the diary or other tables changed"
[ "$(q "select reference_food_id from public.log_entries where client_id = 'b1a1a1a1-0000-4000-8000-000000000099'")" = "$linked_before" ] || fail "scenario 2: the diary entry points at another food"
[ "$(q "select source_id from public.reference_foods where id = '$linked_before'")" = 170845 ] || fail "scenario 2: the linked food is not mozzarella"
[ "$(q "select count(*) from public.reference_foods where id = any (string_to_array('$kept', ',')::uuid[])")" = "$kept_n" ] || fail "scenario 2: foods that were in the backup lost their id"
echo "Old backup test: OK (all $total USDA foods back; $kept_n kept their id; the diary and its link unchanged)"
