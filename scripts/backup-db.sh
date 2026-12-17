#!/usr/bin/env bash
# Makes an ENCRYPTED backup of the data: every table of the "public" schema plus the people (auth.users and
# auth.identities, so the diary stays attached to the right person with the same login). Read-only: it only
# reads from the database.
#
# Usage:  BACKUP_PASSPHRASE=... scripts/backup-db.sh DB_URL OUT_FILE.tar.gpg
#
# The result is a GnuPG symmetric (AES-256) file. GnuPG protects the file against tampering and damage:
# a changed or cut file does not decrypt. The script checks the dump, encrypts it, then decrypts it again and
# compares, and only then leaves the file. The unencrypted dump lives only in a temporary folder that is removed.
set -euo pipefail

url="${1:?DB_URL missing}"
out="${2:?output file missing}"
case "$out" in *.tar.gpg) ;; *) echo "Output file must end with .tar.gpg" >&2; exit 2 ;; esac
pass="${BACKUP_PASSPHRASE:-}"
if [ "${#pass}" -lt 20 ]; then echo "BACKUP_PASSPHRASE is missing or shorter than 20 characters." >&2; exit 2; fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$(dirname "$out")"

echo "Dumping data..."
pg_dump "$url" --format=custom --data-only --no-owner --no-privileges \
  --table='public.*' --table=auth.users --table=auth.identities \
  --file="$work/data.dump"
pg_restore --list "$work/data.dump" > "$work/toc.txt"   # fails if the dump is not a readable archive
tables="$(grep -c ' TABLE DATA ' "$work/toc.txt" || true)"
if [ "$tables" -lt 3 ]; then echo "The dump has only $tables tables: something is wrong." >&2; exit 1; fi

echo "Counting rows (goes into the manifest, used to check a restore)..."
{
  echo "eatntrain backup"
  echo "made_at_utc: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "tables_in_dump: $tables"
  psql "$url" -X -At -c "select 'migration: ' || version from supabase_migrations.schema_migrations order by version" 2>/dev/null || true
  psql "$url" -X -At -c "
    select format('rows %s: %s', t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %s', t), false, true, '')))[1]::text)
    from (
      select format('%I.%I', schemaname, tablename) as t from pg_tables where schemaname = 'public'
      union all select 'auth.users' union all select 'auth.identities'
    ) s order by t"
} > "$work/manifest.txt"
if ! grep -q '^rows auth.users:' "$work/manifest.txt"; then echo "Manifest is incomplete." >&2; exit 1; fi

tar -C "$work" -cf "$work/backup.tar" data.dump manifest.txt
sha256sum "$work/backup.tar" | cut -d' ' -f1 > "$work/backup.tar.sha256"

echo "Encrypting..."
gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 \
  --symmetric --cipher-algo AES256 --s2k-mode 3 --s2k-digest-algo SHA512 --s2k-count 65011712 \
  --output "$work/backup.tar.gpg" "$work/backup.tar" 3<<<"$pass"

echo "Checking that the encrypted file decrypts to exactly the same data..."
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$work/backup.tar.gpg" 3<<<"$pass" > "$work/check.tar"
[ "$(sha256sum "$work/check.tar" | cut -d' ' -f1)" = "$(cat "$work/backup.tar.sha256")" ] || { echo "Round trip failed." >&2; exit 1; }
packets="$(gpg --list-packets "$work/backup.tar.gpg" 2>/dev/null || true)"
case "$packets" in *"encrypted data packet"*) ;; *) echo "File is not encrypted." >&2; exit 1 ;; esac
[ "$(tar -tf "$work/check.tar" | sort | tr '\n' ' ')" = "data.dump manifest.txt " ] || { echo "Unexpected archive content." >&2; exit 1; }

mv "$work/backup.tar.gpg" "$out"
echo "Backup written: $(basename "$out") ($(wc -c < "$out") bytes, $tables tables)."
