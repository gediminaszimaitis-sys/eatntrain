#!/usr/bin/env bash
# One run of the weekly backup: makes ONE encrypted file in OUT_DIR, checks it and writes the step summary.
# The workflow backup.yml and the restore test in check.yml both call this script.
# Usage: BACKUP_PASSPHRASE=... scripts/make-backup.sh DB_URL OUT_DIR
set -euo pipefail

url="${1:-}"
dir="${2:-}"
if [ -z "$url" ]; then echo "::error::GitHub paslaptis SUPABASE_DB_URL nenustatyta." >&2; exit 1; fi
if [ -z "$dir" ]; then echo "Usage: make-backup.sh DB_URL OUT_DIR" >&2; exit 2; fi
if [ -z "${BACKUP_PASSPHRASE:-}" ]; then echo "::error::GitHub paslaptis BACKUP_PASSPHRASE nenustatyta." >&2; exit 1; fi

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$dir"
file="$dir/eatntrain-$(date -u +%Y-%m-%d-%H%M).tar.gpg"
"$here/backup-db.sh" "$url" "$file"

# Only one encrypted file may be in the folder; nothing else may leave the job.
test "$(find "$dir" -mindepth 1 | wc -l)" = 1 || { echo "::error::Unexpected files in $dir" >&2; exit 1; }
"$here/verify-backup-file.sh" "$dir"/*

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "## Atsarginė kopija sukurta"
    echo
    echo "Failas: \`$(basename "$file")\` ($(wc -c < "$file") baitų), užšifruotas. Laikomas 90 dienų."
    echo "Atsisiuntimas ir atkūrimas: docs/ATKURIMAS.md"
  } >> "$GITHUB_STEP_SUMMARY"
fi
