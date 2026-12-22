#!/usr/bin/env bash
# Test of the "one file" copy (scripts/json-copy-export.sql -> scripts/json-copy-restore.sh) on a database that has the migrations
# and the FICTIONAL seed (made-up people and food). Needs a superuser connection and psql, python3.
# Usage: scripts/test-json-copy.sh DB_URL
# 1. every table has rows (otherwise the comparison proves nothing); take a fingerprint (row count + md5 of every row) of the ten tables
# 2. export (the very query of the guide), as a CSV like the one the SQL Editor gives
# 3. empty the ten tables, restore, compare the fingerprints: every value of every row is back
# 4. a second restore into a non-empty database is refused and changes nothing; a person that does not exist is refused; the plain
#    json file works too
# 5. a "new project": the USDA foods have other ids -> the entries find them again by source + source_id (from the map)
set -euo pipefail
url="${1:?DB_URL missing}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
q() { psql -X -At -v ON_ERROR_STOP=1 "$url" -c "$1"; }

fingerprint() {
  psql -X -At -v ON_ERROR_STOP=1 "$url" -c "
    select t || '|' || n || '|' || h from (
      select 'log_entries' t, count(*) n, md5(coalesce(string_agg(x::text, E'\n' order by x::text), '')) h from public.log_entries x
      union all select 'foods', count(*), md5(coalesce(string_agg(x::text, E'\n' order by x::text), '')) from public.foods x
      union all select 'portions', count(*), md5(coalesce(string_agg(x::text, E'\n' order by x::text), '')) from public.portions x where user_id is not null
      union all select 'recipes', count(*), md5(coalesce(string_agg(x::text, E'\n' order by x::text), '')) from public.recipes x
      union all select 'recipe_items', count(*), md5(coalesce(string_agg(x::text, E'\n' order by x::text), '')) from public.recipe_items x
      union all select 'targets', count(*), md5(coalesce(string_agg(x::text, E'\n' order by x::text), '')) from public.targets x
      union all select 'profiles', count(*), md5(coalesce(string_agg(x::text, E'\n' order by x::text), '')) from public.profiles x
      union all select 'ai_usage', count(*), md5(coalesce(string_agg(x::text, E'\n' order by x::text), '')) from public.ai_usage x
      union all select 'off_foods', count(*), md5(coalesce(string_agg(x::text, E'\n' order by x::text), '')) from public.off_foods x
      union all select 'off_calls', count(*), md5(coalesce(string_agg(x::text, E'\n' order by x::text), '')) from public.off_calls x
    ) s order by 1"
}

wipe() {
  psql -X -q -v ON_ERROR_STOP=1 "$url" <<'SQL'
delete from public.log_entries;
delete from public.recipe_items;
delete from public.recipes;
delete from public.portions where user_id is not null;
delete from public.foods;
delete from public.targets;
delete from public.profiles;
delete from public.ai_usage;
delete from public.off_foods;
update public.off_calls set user_id = null, barcode = null, called_at = '1970-01-01 00:00:00+00';
SQL
}

# made-up extra rows for the two tables the seed leaves empty (ai_usage, off_calls)
psql -X -q -v ON_ERROR_STOP=1 "$url" <<'SQL'
insert into public.ai_usage (user_id, request_id, status, local_date, month_start, model, input_tokens, output_tokens, cost_usd, response, finished_at)
  select user_id, 'cc000000-0000-4000-8000-000000000001', 'done', date '2026-12-01', date '2026-12-01', 'test-model', 1200, 300, 0.012345, '{"fiction": true}', now()
  from public.profiles limit 1;
update public.off_calls set user_id = (select user_id from public.profiles limit 1), barcode = '4770000100016', called_at = '2026-12-01 10:00:00+00'
  where slot = (select min(slot) from public.off_calls);
SQL
# one made-up entry that points at a USDA food (the seed has none)
psql -X -q -v ON_ERROR_STOP=1 "$url" <<'SQL'
insert into public.log_entries (user_id, client_id, local_date, eaten_at, meal, name, reference_food_id, confidence, method, grams)
  select p.user_id, 'cc000000-0000-4000-8000-000000000002', date '2026-12-02', timestamptz '2026-12-02 10:00:00+02', 'pietus', 'Bandomasis USDA', r.id, 'verified', 'manual', 150
  from (select user_id from public.profiles limit 1) p, (select id from public.reference_foods order by id limit 1) r;
SQL
# 1
fingerprint > "$work/before.txt"
for t in log_entries foods portions recipes recipe_items targets profiles ai_usage off_foods; do
  n="$(grep "^$t|" "$work/before.txt" | cut -d'|' -f2)"
  test "${n:-0}" -ge 1 || { echo "json copy test: the seed has no rows in $t" >&2; exit 1; }
done
test "$(q "select count(*) from public.off_calls where barcode is not null")" -ge 1 || { echo "json copy test: off_calls has no used place" >&2; exit 1; }
test "$(q "select count(*) from public.log_entries where deleted_at is not null")" -ge 1
test "$(q "select count(*) from public.log_entries where grams is null")" -ge 1
test "$(q "select count(*) from public.log_entries where reference_food_id is not null")" -ge 1
# an "old" stored value that today's formula would not give: the restore must not recount it
psql -X -q -v ON_ERROR_STOP=1 "$url" -c "
  alter table public.log_entries disable trigger log_entries_compute_totals;
  update public.log_entries set kcal = 111.111 where id = 'a1000000-0000-4000-8000-000000000004';
  alter table public.log_entries enable trigger log_entries_compute_totals;"
fingerprint > "$work/before.txt"

# 2: the query of the guide, as a csv with a header line
sql="$(grep -v '^--' "$here/json-copy-export.sql" | tr '\n' ' ' | sed 's/; *$//')"
psql -X -q -v ON_ERROR_STOP=1 "$url" -c "\\copy ($sql) to '$work/copy.csv' with (format csv, header true)"
head -1 "$work/copy.csv" | grep -qx 'all_tables_json'
psql -X -q -v ON_ERROR_STOP=1 "$url" -c "\\copy ($(grep -v '^--' "$here/json-copy-refmap.sql" | tr '\n' ' ' | sed 's/; *$//')) to '$work/refmap.csv' with (format csv, header true)"

psql -X -At -v ON_ERROR_STOP=1 "$url" -c "$sql" > "$work/copy.json"

# 3
wipe
"$here/json-copy-restore.sh" "$url" "$work/copy.csv"
fingerprint > "$work/after.txt"
diff "$work/before.txt" "$work/after.txt"
echo "json copy: every value of every row is back"

# 4a: not empty -> refused, nothing changes
if "$here/json-copy-restore.sh" "$url" "$work/copy.csv" 2> "$work/err.txt"; then echo "json copy test: a restore into a non-empty database was NOT refused" >&2; exit 1; fi
grep -q "not empty" "$work/err.txt"
fingerprint > "$work/after2.txt"; diff "$work/before.txt" "$work/after2.txt"
# 4b: a person that does not exist -> refused, nothing written
uid="$(q "select user_id from public.profiles limit 1")"
wipe
sed "s/$uid/99999999-9999-4999-8999-999999999999/g" "$work/copy.csv" > "$work/stranger.csv"
if "$here/json-copy-restore.sh" "$url" "$work/stranger.csv" 2> "$work/err.txt"; then echo "json copy test: a missing person was NOT refused" >&2; exit 1; fi
test "$(q "select count(*) from public.log_entries")" = 0
# 4c: a file that is not a copy
echo 'not,a,copy' > "$work/bad.csv"
if "$here/json-copy-restore.sh" "$url" "$work/bad.csv" 2>/dev/null; then echo "json copy test: a bad file was NOT refused" >&2; exit 1; fi
# 4d: the plain json value (not a csv) works too
"$here/json-copy-restore.sh" "$url" "$work/copy.json"
fingerprint > "$work/after3.txt"; diff "$work/before.txt" "$work/after3.txt"

# 5: a new project: the USDA foods have other ids. Keep the old ids in a list, then give every USDA food a new id (and its shared portions).
q "select r.id || '|' || r.source_id || '|' || coalesce((select count(*) from public.log_entries l where l.reference_food_id = r.id), 0) from public.reference_foods r order by r.id" > "$work/refs-before.txt"
q "select l.id || '|' || (select r.source_id from public.reference_foods r where r.id = l.reference_food_id) from public.log_entries l where l.reference_food_id is not null order by l.id" > "$work/links-before.txt"
q "select i.id || '|' || (select r.source_id from public.reference_foods r where r.id = i.reference_food_id) from public.recipe_items i where i.reference_food_id is not null order by i.id" > "$work/items-before.txt"
wipe
psql -X -q -v ON_ERROR_STOP=1 "$url" <<'SQL'
begin;
set local session_replication_role = replica;
create temp table _newid as select id as old_id, gen_random_uuid() as new_id from public.reference_foods;
update public.portions p set reference_food_id = n.new_id from _newid n where p.reference_food_id = n.old_id;
update public.reference_foods r set id = n.new_id from _newid n where r.id = n.old_id;
commit;
SQL
# the copy has its own map (the file of the guide): it finds the foods by source + source_id
"$here/json-copy-restore.sh" "$url" "$work/copy.csv"
q "select l.id || '|' || (select r.source_id from public.reference_foods r where r.id = l.reference_food_id) from public.log_entries l where l.reference_food_id is not null order by l.id" > "$work/links-after.txt"
q "select i.id || '|' || (select r.source_id from public.reference_foods r where r.id = i.reference_food_id) from public.recipe_items i where i.reference_food_id is not null order by i.id" > "$work/items-after.txt"
diff "$work/links-before.txt" "$work/links-after.txt"
diff "$work/items-before.txt" "$work/items-after.txt"
echo "json copy: new project (other USDA ids) found again by source + source_id"
# an older copy without the map, plus the separate map file
wipe
python3 - "$work/copy.csv" "$work/nomap.csv" <<'PY'
import csv, json, sys
csv.field_size_limit(sys.maxsize)
rows = list(csv.reader(open(sys.argv[1], encoding='utf-8', newline='')))
doc = json.loads(rows[1][0])
doc.pop('reference_food_map', None)
with open(sys.argv[2], 'w', encoding='utf-8', newline='') as f:
    w = csv.writer(f); w.writerow(rows[0]); w.writerow([json.dumps(doc)])
PY
if [ "$(wc -l < "$work/items-before.txt")" -ge 1 ]; then
  if "$here/json-copy-restore.sh" "$url" "$work/nomap.csv" 2>/dev/null; then echo "json copy test: ingredient without a USDA food was NOT refused" >&2; exit 1; fi
  test "$(q "select count(*) from public.recipe_items")" = 0
fi
# map of the OLD project (refmap.csv was made before the ids changed)
"$here/json-copy-restore.sh" "$url" "$work/nomap.csv" "$work/refmap.csv"
q "select l.id || '|' || (select r.source_id from public.reference_foods r where r.id = l.reference_food_id) from public.log_entries l where l.reference_food_id is not null order by l.id" > "$work/links-after2.txt"
diff "$work/links-before.txt" "$work/links-after2.txt"
# put the USDA ids back as they were (other tests run on this database afterwards)
psql -X -q -v ON_ERROR_STOP=1 "$url" <<SQL
begin;
set local session_replication_role = replica;
create temp table _back (old_id uuid, source_id text);
$(awk -F'|' '{printf "insert into _back values (%c%s%c, %c%s%c);\n", 39,$1,39, 39,$2,39}' "$work/refs-before.txt")
create temp table _cur as select b.old_id, r.id as cur_id from _back b join public.reference_foods r on r.source_id = b.source_id;
update public.portions p set reference_food_id = c.old_id from _cur c where p.reference_food_id = c.cur_id;
update public.log_entries p set reference_food_id = c.old_id from _cur c where p.reference_food_id = c.cur_id;
update public.recipe_items p set reference_food_id = c.old_id from _cur c where p.reference_food_id = c.cur_id;
update public.reference_foods r set id = c.old_id from _cur c where r.id = c.cur_id;
commit;
SQL
q "select r.id || '|' || r.source_id || '|' || coalesce((select count(*) from public.log_entries l where l.reference_food_id = r.id), 0) from public.reference_foods r order by r.id" > "$work/refs-final.txt"
diff "$work/refs-before.txt" "$work/refs-final.txt"
fingerprint > "$work/final.txt"; diff "$work/before.txt" "$work/final.txt"
echo "json copy test: OK"
