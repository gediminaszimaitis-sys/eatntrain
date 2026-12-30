#!/usr/bin/env bash
# Restore from an OLDER backup: the shared USDA foods must all be there afterwards, and nothing of the diary may change.
#  1. a backup made before the USDA migration (no USDA rows at all),
#  2. a backup that has only some of the USDA rows and a diary entry pointing at one of them,
#  3. a target that already holds a person's portion: the restore must refuse and change nothing,
#  4. a backup made before PR 3a (no batch/AI columns, no log_meal, no shared portions) restored into today's schema,
#  5. a backup made before millilitres (no basis / ml / package_ml / serving_ml): every old row comes back in grams and the day sums are the same.
# Shared USDA portions are checked in every scenario (the same grams for the same foods; ids may differ).
# Each is restored into a fresh database (migrations applied, so all USDA rows exist there with new ids).
# Usage: BACKUP_PASSPHRASE=... RESET_DB='command that makes a fresh migrated empty database' scripts/test-restore-usda.sh DB_URL
# DB_URL is a database that already holds the fictional seed and all USDA rows; RESET_DB must give the same URL a fresh one.
set -euo pipefail

url="${1:?DB_URL missing}"
: "${RESET_DB:?RESET_DB missing}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE missing}"
root="$(cd "$(dirname "$0")/.." && pwd)"
batch=5d1a0000-0000-4000-8000-000000000001
# every food that migrations put there: the 76 old ones (batch ...0001) and the stage 1 files (batches ...0101 .. ...0199, task 1.9 PR 3)
mig="(import_batch = '$batch' or import_batch::text ~ '^5d1a0000-0000-4000-8000-0000000001[0-9][0-9]$')"
notmig="(not $mig)"
total=$(( $(wc -l < "$root/data/usda/foods.csv") - 1 + $(wc -l < "$root/data/usda/stage1-foods.csv") - 1 + $(wc -l < "$root/data/usda/composed.csv") - 1 ))
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

q() { psql "$url" -X -At -c "$1"; }
ref_hash() { q "select count(*) || '|' || coalesce(md5(string_agg((to_jsonb(f) - 'id' - 'imported_at')::text, E'\n' order by source_id)), 'empty') from public.reference_foods f where $mig"; }
# shared USDA portions (without ids and times: after a restore they may be new rows) and everything else about portions
usda_portion_hash() { q "select count(*) || '|' || coalesce(md5(string_agg(f.source_id || '/' || p.label || '/' || p.grams, E'\n' order by f.source_id, p.label)), 'empty') from public.portions p join public.reference_foods f on f.id = p.reference_food_id where p.user_id is null and ${mig//import_batch/f.import_batch}"; }
rest_portion_hash() { q "select count(*) || '|' || coalesce(md5(string_agg(to_jsonb(p)::text, E'\n' order by p.id)), 'empty') from public.portions p where not (p.user_id is null and p.reference_food_id in (select id from public.reference_foods where $mig))"; }
other_hash() { "$root/scripts/db-fingerprint.sh" "$url" | grep -v -e '^public.reference_foods|' -e '^public.portions|'; echo "rest-portions|$(rest_portion_hash)"; }
# removes USDA foods (and, first, their shared portions: portions point at foods) the way an older database would not have them
drop_usda() { q "delete from public.portions where user_id is null and reference_food_id in ($1)" >/dev/null; q "delete from public.reference_foods where id in ($1)" >/dev/null; }
fail() { echo "Old backup test: $*" >&2; exit 1; }
# compares a saved fingerprint with the current one and shows WHICH table differs
same() { # $1 = saved fingerprint, $2 = current fingerprint, $3 = message
  [ "$1" = "$2" ] || { diff <(echo "$1") <(echo "$2") >&2 || true; fail "$3"; }
}
fresh_and_restore() {
  eval "$RESET_DB" >/dev/null
  [ "$(q "select count(*) from public.reference_foods where $mig")" = "$total" ] || fail "the fresh database has not got all $total USDA foods from the migrations"
  [ "$(q 'select count(*) from public.log_entries')" = 0 ] || fail "the fresh database is not empty"
  CONFIRM_RESTORE=yes "$root/scripts/restore-backup.sh" "$1" "$url" >/dev/null
}

[ "$(q "select count(*) from public.reference_foods where $mig")" = "$total" ] || fail "start with all $total USDA foods"
# an entry that points at a USDA food that scenario 1 drops (as the API tests do in CI): dropping must not break the comparison
q "insert into public.log_entries (user_id, client_id, local_date, meal, name, reference_food_id, confidence, method, grams, kcal_per100)
   select 'aaaaaaaa-0000-4000-8000-000000000001', 'b1a1a1a1-0000-4000-8000-000000000098', '2026-03-10', 'pusryciai', f.name, f.id, 'verified', 'manual', 50, f.kcal_per100
   from public.reference_foods f where f.source_id = '171287'" >/dev/null
ref_before="$(ref_hash)"
"$root/scripts/make-backup.sh" "$url" "$work/full" >/dev/null
portions_before="$(usda_portion_hash)"
[ "${portions_before%%|*}" -ge 10 ] || fail "start with the shared USDA portions (found ${portions_before%%|*})"
foreign_before="$(q "select count(*) from public.reference_foods where $notmig")"

# 1. a backup made before the USDA migration: the USDA rows are not in it
drop_usda "select id from public.reference_foods where $mig"
# (taken AFTER the drop: entries that pointed at a dropped food lose that link, exactly as in a database that never had it)
other_before="$(other_hash)"
"$root/scripts/make-backup.sh" "$url" "$work/old" >/dev/null
fresh_and_restore "$work"/old/*.tar.gpg
[ "$(ref_hash)" = "$ref_before" ] || fail "scenario 1: the USDA foods are not all back with the same values"
[ "$(usda_portion_hash)" = "$portions_before" ] || fail "scenario 1: the shared USDA portions are not all back with the same grams"
same "$other_before" "$(other_hash)" "scenario 1: the diary or other tables changed"
[ "$(q "select count(*) from public.reference_foods where $notmig")" = "$foreign_before" ] || fail "scenario 1: the other reference foods changed"

# 2. a backup that has half of the USDA rows and a diary entry that points at one of them (mozzarella, FDC 170845)
q "insert into public.log_entries (user_id, client_id, local_date, meal, name, reference_food_id, confidence, method, grams, kcal_per100)
   select 'aaaaaaaa-0000-4000-8000-000000000001', 'b1a1a1a1-0000-4000-8000-000000000099', '2026-03-11', 'pusryciai', f.name, f.id, 'verified', 'manual', 30, f.kcal_per100
   from public.reference_foods f where f.source_id = '170845'" >/dev/null
drop_usda "select id from (select id, source_id, row_number() over (order by source_id) as rn from public.reference_foods where $mig) x
     where rn % 2 = 0 and source_id <> '170845'"
kept="$(q "select string_agg(id::text, ',' order by id) from public.reference_foods where $mig")"
kept_n="$(q "select count(*) from public.reference_foods where $mig")"
[ "$kept_n" -gt 20 ] && [ "$kept_n" -lt "$total" ] || fail "scenario 2: the partial backup is not partial ($kept_n of $total)"
linked_before="$(q "select reference_food_id from public.log_entries where client_id = 'b1a1a1a1-0000-4000-8000-000000000099'")"
other_before2="$(other_hash)"
rm -rf "$work/old"
"$root/scripts/make-backup.sh" "$url" "$work/part" >/dev/null
fresh_and_restore "$work"/part/*.tar.gpg
[ "$(ref_hash)" = "$ref_before" ] || fail "scenario 2: the USDA foods are not all back with the same values"
[ "$(usda_portion_hash)" = "$portions_before" ] || fail "scenario 2: the shared USDA portions are not all back with the same grams"
same "$other_before2" "$(other_hash)" "scenario 2: the diary or other tables changed"
[ "$(q "select reference_food_id from public.log_entries where client_id = 'b1a1a1a1-0000-4000-8000-000000000099'")" = "$linked_before" ] || fail "scenario 2: the diary entry points at another food"
[ "$(q "select source_id from public.reference_foods where id = '$linked_before'")" = 170845 ] || fail "scenario 2: the linked food is not mozzarella"
[ "$(q "select count(*) from public.reference_foods where id = any (string_to_array('$kept', ',')::uuid[])")" = "$kept_n" ] || fail "scenario 2: foods that were in the backup lost their id"

# 3. a database that already has a person's portion must refuse the restore and stay as it is
rm -rf "$work/part"
"$root/scripts/make-backup.sh" "$url" "$work/own" >/dev/null
eval "$RESET_DB" >/dev/null
# only a portion (no person, no food row: foreign keys are switched off for this one insert), so the PORTION rule alone must stop the restore
psql "$url" -X -q -v ON_ERROR_STOP=1 -c "set session_replication_role = replica;
  insert into public.portions (user_id, food_id, label, grams) values ('eeeeeeee-0000-4000-8000-00000000000e', 'e0000000-0000-4000-8000-000000000001', 'mano porcija', 50)" >/dev/null
before3="$("$root/scripts/db-fingerprint.sh" "$url")"
if CONFIRM_RESTORE=yes "$root/scripts/restore-backup.sh" "$work"/own/*.tar.gpg "$url" >"$work/refused.txt" 2>&1; then fail "scenario 3: a restore into a database with a person's portion was accepted"; fi
grep -q "belong to a person" "$work/refused.txt" || fail "scenario 3: the refusal does not say why ($(cat "$work/refused.txt"))"
[ "$("$root/scripts/db-fingerprint.sh" "$url")" = "$before3" ] || fail "scenario 3: the refused restore changed the database"
[ "$(usda_portion_hash)" = "$portions_before" ] || fail "scenario 3: shared portions changed although the restore was refused"

# 4. a backup made BEFORE this change (no batch / AI columns, no shared portions, no log_meal) restores into the new schema
fresh_and_restore "$work"/full/*.tar.gpg   # back to the full state: seed + all USDA foods + shared portions, new schema
[ "$(usda_portion_hash)" = "$portions_before" ] || fail "scenario 4: could not get back to the full state"
log_hash() { q "select count(*) || '|' || coalesce(md5(string_agg((to_jsonb(x) - 'batch_id' - 'ai_model' - 'ai_grams_estimate')::text, E'\\n' order by x.id)), 'empty') from public.log_entries x"; }
no_log() { other_hash | grep -v '^public.log_entries|'; }
psql "$url" -X -q -v ON_ERROR_STOP=1 -f "$root/supabase/tests/support/downgrade-to-before-3a.sql" >/dev/null
[ "$(q "select count(*) from information_schema.columns where table_name = 'log_entries' and column_name in ('batch_id', 'ai_model', 'ai_grams_estimate')")" = 0 ] || fail "scenario 4: the downgrade did not remove the new columns"
[ "$(q "select count(*) from pg_proc where proname = 'log_meal'")" = 0 ] || fail "scenario 4: the downgrade did not remove log_meal"
log_before="$(log_hash)"
other_before4="$(no_log)"
"$root/scripts/make-backup.sh" "$url" "$work/pre3a" >/dev/null
fresh_and_restore "$work"/pre3a/*.tar.gpg
[ "$(q "select count(*) from information_schema.columns where table_name = 'log_entries' and column_name in ('batch_id', 'ai_model', 'ai_grams_estimate')")" = 3 ] || fail "scenario 4: the new columns are missing after the restore"
[ "$(q "select count(*) from public.log_entries where batch_id is not null or ai_model is not null or ai_grams_estimate is not null")" = 0 ] || fail "scenario 4: old entries got batch or AI values"
[ "$(log_hash)" = "$log_before" ] || fail "scenario 4: the diary changed (apart from the new empty columns)"
same "$other_before4" "$(no_log)" "scenario 4: other tables changed"
[ "$(ref_hash)" = "$ref_before" ] || fail "scenario 4: the USDA foods are not all back"
[ "$(usda_portion_hash)" = "$portions_before" ] || fail "scenario 4: the shared USDA portions are not all back after restoring a backup made before them"
[ "$(q "select count(*) from pg_proc where proname = 'log_meal'")" = 1 ] || fail "scenario 4: log_meal is missing in the new schema"

# 5. a backup made BEFORE millilitres: the new columns get their defaults (unit g, no ml), nothing else changes, the day sums are the same
fresh_and_restore "$work"/full/*.tar.gpg   # back to the full state in the new schema
[ "$(usda_portion_hash)" = "$portions_before" ] || fail "scenario 5: could not get back to the full state"
strip_hash() { for t in log_entries foods off_foods; do q "select '$t|' || count(*) || '|' || coalesce(md5(string_agg((to_jsonb(x) - 'basis' - 'ml' - 'package_ml' - 'serving_ml')::text, E'\\n' order by x.id)), 'empty') from public.$t x"; done; }
sums() { q "select count(*) || '|' || coalesce(md5(string_agg(user_id || '/' || local_date || '/' || coalesce(s::text, 'n') || '/' || n, E'\\n' order by user_id, local_date)), 'empty') from (select user_id, local_date, sum(kcal) as s, count(*) as n from public.log_entries where deleted_at is null group by 1, 2) z"; }
no_ml_tables() { other_hash | grep -v -e '^public.log_entries|' -e '^public.foods|' -e '^public.off_foods|'; }
[ "$(q "select count(*) from public.log_entries")" -ge 1 ] || fail "scenario 5: the full state has no diary rows to compare"
strip_before="$(strip_hash)"; sums_before="$(sums)"; other_before5="$(no_ml_tables)"
psql "$url" -X -q -v ON_ERROR_STOP=1 -f "$root/supabase/tests/support/downgrade-to-before-ml.sql" >/dev/null
[ "$(q "select count(*) from information_schema.columns where table_schema = 'public' and column_name in ('basis', 'ml', 'package_ml', 'serving_ml')")" = 0 ] || fail "scenario 5: the downgrade did not remove the ml columns"
"$root/scripts/make-backup.sh" "$url" "$work/preml" >/dev/null
fresh_and_restore "$work"/preml/*.tar.gpg
[ "$(q "select count(*) from information_schema.columns where table_schema = 'public' and column_name in ('basis', 'ml', 'package_ml', 'serving_ml')")" = 8 ] || fail "scenario 5: the new schema lacks the ml columns"
[ "$(q "select count(*) from public.log_entries where basis <> 'g' or ml is not null")" = 0 ] || fail "scenario 5: restored diary rows are not all in grams"
[ "$(q "select count(*) from public.foods where basis <> 'g' or package_ml is not null or serving_ml is not null")" = 0 ] || fail "scenario 5: restored foods are not all in grams"
[ "$(q "select count(*) from public.off_foods where basis <> 'g' or package_ml is not null or serving_ml is not null")" = 0 ] || fail "scenario 5: restored OFF foods are not all in grams"
same "$strip_before" "$(strip_hash)" "scenario 5: diary, own foods or OFF foods changed (apart from the new default columns)"
[ "$(sums)" = "$sums_before" ] || fail "scenario 5: the sums of the days changed after restoring a backup made before millilitres"
same "$other_before5" "$(no_ml_tables)" "scenario 5: other tables changed"

echo "Old backup test: OK (all $total USDA foods back; $kept_n kept their id; the diary and its link unchanged)"
