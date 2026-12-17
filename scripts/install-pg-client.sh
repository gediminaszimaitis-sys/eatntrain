#!/usr/bin/env bash
# Installs the PostgreSQL client tools (pg_dump, pg_restore, psql) of the SAME major version as the database
# at the given address, on a GitHub Actions runner (Ubuntu). pg_dump refuses to dump a newer server.
# Usage: scripts/install-pg-client.sh DB_URL      (the address is never printed)
set -euo pipefail

url="${1:?DB_URL missing}"
num="$(psql "$url" -X -tA -c 'show server_version_num')"
major=$((num / 10000))
echo "Database server major version: $major"

if [ -x "/usr/lib/postgresql/$major/bin/pg_dump" ]; then
  echo "PostgreSQL $major client tools are already installed."
else
  sudo install -d /usr/share/postgresql-common/pgdg
  sudo curl -fsS -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" |
    sudo tee /etc/apt/sources.list.d/pgdg.list >/dev/null
  sudo apt-get update -qq
  sudo apt-get install -y -qq "postgresql-client-$major"
fi

if [ -n "${GITHUB_PATH:-}" ]; then echo "/usr/lib/postgresql/$major/bin" >> "$GITHUB_PATH"; fi
"/usr/lib/postgresql/$major/bin/pg_dump" --version
