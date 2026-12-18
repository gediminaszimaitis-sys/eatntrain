#!/usr/bin/env bash
# Prints the migrations that are in the repository but NOT yet applied to the database at the given address, one file
# name per line, oldest first (nothing printed = nothing to apply). Only READS from the database.
# A migration counts as applied when its version (the number before the first "_" in the file name) is in
# supabase_migrations.schema_migrations, which "supabase db push" fills in. If that table does not exist yet, all are pending.
# Versions that are in the database but not in the repository are only mentioned on stderr (e.g. an older commit is checked).
# Usage: scripts/pending-migrations.sh DB_URL      Env: MIGRATIONS_DIR (default: supabase/migrations next to scripts/)
set -euo pipefail

url="${1:?DB_URL missing}"
dir="${MIGRATIONS_DIR:-$(cd "$(dirname "$0")/.." && pwd)/supabase/migrations}"

has_table="$(psql "$url" -X -tA -v ON_ERROR_STOP=1 -c "select to_regclass('supabase_migrations.schema_migrations') is not null")"
applied=""
if [ "$has_table" = "t" ]; then
  applied="$(psql "$url" -X -tA -v ON_ERROR_STOP=1 -c "select version from supabase_migrations.schema_migrations order by version")"
fi

local_versions=""
for f in "$dir"/*.sql; do
  [ -e "$f" ] || continue
  name="$(basename "$f")"
  version="${name%%_*}"
  local_versions+="$version"$'\n'
  if ! printf '%s\n' "$applied" | grep -qx -- "$version"; then
    echo "$name"
  fi
done

while IFS= read -r v; do
  [ -n "$v" ] || continue
  printf '%s' "$local_versions" | grep -qx -- "$v" || echo "Pastaba: bazėje yra migracija $v, kurios šiame kode nėra." >&2
done <<< "$applied"
