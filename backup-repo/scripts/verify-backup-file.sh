#!/usr/bin/env bash
# Checks that every given file is a GnuPG-encrypted backup: it exists, is not empty, is named *.tar.gpg and its
# packets say "encrypted data packet". Used by the weekly backup workflow, by backup-db.sh and by the restore
# test in CI, so CI runs exactly the code the real run runs.
#
# Usage: scripts/verify-backup-file.sh FILE...
#
# gpg --list-packets on a symmetric file asks for a passphrase and exits with 2 although it prints the packets.
# So: no questions (--batch --no-tty, stdin from /dev/null), the exit code is ignored, the output is what counts.
set -euo pipefail

if [ "$#" -lt 1 ]; then echo "Usage: verify-backup-file.sh FILE..." >&2; exit 2; fi

for f in "$@"; do
  case "$f" in *.tar.gpg) ;; *) echo "::error::Not a backup file name (must end with .tar.gpg): $f" >&2; exit 1 ;; esac
  if [ ! -f "$f" ]; then echo "::error::Backup file does not exist: $f" >&2; exit 1; fi
  if [ ! -s "$f" ]; then echo "::error::Backup file is empty: $f" >&2; exit 1; fi
  packets="$(gpg --batch --no-tty --list-packets "$f" </dev/null 2>/dev/null || true)"
  case "$packets" in
    *"encrypted data packet"*) ;;
    *) echo "::error::File is not GnuPG-encrypted: $f" >&2; exit 1 ;;
  esac
  echo "OK, encrypted: $(basename "$f") ($(wc -c < "$f") bytes)"
done
