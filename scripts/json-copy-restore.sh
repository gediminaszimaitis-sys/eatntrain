#!/usr/bin/env bash
# Restores a "one file" copy (the CSV you downloaded after running scripts/json-copy-export.sql) into an EMPTY database that has the
# migrations applied. Usage:  scripts/json-copy-restore.sh DB_URL COPY.csv
# REFMAP.csv (optional): the result of scripts/json-copy-refmap.sql, needed only when the copy has no reference_food_map and the
# database is a NEW project (USDA foods have other ids there).
# COPY.csv is the downloaded file (one column all_tables_json, with a header line). A plain .json file with the json value also works.
# It refuses a database that already has data (see scripts/json-copy-restore.sql). The address is never printed.
set -euo pipefail

url="${1:?DB_URL missing}"
file="${2:?copy file missing}"
[ -f "$file" ] || { echo "No such file: $file" >&2; exit 1; }
ref="${3:-}"
if [ -n "$ref" ] && [ ! -f "$ref" ]; then echo "No such file: $ref" >&2; exit 1; fi
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# a CSV from the SQL Editor has a header line; a plain json file does not start with the header: wrap it into one csv cell
if head -c 1 "$file" | grep -q '[{[]'; then
  python3 - "$file" "$work/in.csv" <<'PY'
import csv, sys
text = open(sys.argv[1], encoding='utf-8').read()
with open(sys.argv[2], 'w', encoding='utf-8', newline='') as out:
    w = csv.writer(out)
    w.writerow(['all_tables_json'])
    w.writerow([text])
PY
else
  cp "$file" "$work/in.csv"
fi

if [ -n "$ref" ]; then cp "$ref" "$work/ref.csv"; else printf 'reference_food_map\n' > "$work/ref.csv"; fi
psql "$url" -X -q -v ON_ERROR_STOP=1 <<SQL
drop schema if exists _jcopy cascade;
create schema _jcopy;
create table _jcopy.src (t text);
create table _jcopy.map (t text);
\copy _jcopy.src from '$work/in.csv' with (format csv, header true)
\copy _jcopy.map from '$work/ref.csv' with (format csv, header true)
SQL
status=0
psql "$url" -X -q -v ON_ERROR_STOP=1 -f "$here/json-copy-restore.sql" || status=$?
psql "$url" -X -q -c 'drop schema if exists _jcopy cascade' >/dev/null
[ "$status" = 0 ] && echo "Restore finished." || { echo "Restore FAILED: nothing was written." >&2; exit "$status"; }
