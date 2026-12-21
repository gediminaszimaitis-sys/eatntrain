#!/usr/bin/env bash
# Asks the PRIVATE backup repository to make an encrypted backup of the real database NOW and waits until it is done.
# Used by the automatic migration before it changes anything. The copy is made and kept there, never in this (public) repository:
# this repository never holds the passphrase of a backup in a place where the copy could land next to it.
# Needs: GH_TOKEN = a fine-grained token with "Actions: read and write" on the backup repository ONLY (secret BACKUP_DISPATCH_TOKEN),
#        BACKUP_REPO = "owner/name" of the backup repository (repository variable). GITHUB_RUN_ID / GITHUB_RUN_ATTEMPT from Actions.
# Prints only "done" or an error: no repository names, no links (this log is public).
set -euo pipefail

repo="${BACKUP_REPO:-}"
if [ -z "$repo" ]; then echo "::error::Nenustatytas kintamasis BACKUP_REPO." >&2; exit 1; fi
if [ -z "${GH_TOKEN:-}" ]; then echo "::error::Nenustatyta paslaptis BACKUP_DISPATCH_TOKEN." >&2; exit 1; fi
case "$repo" in */*) ;; *) echo "::error::BACKUP_REPO turi būti formos savininkas/pavadinimas." >&2; exit 1 ;; esac

rid="mig-${GITHUB_RUN_ID:-0}-${GITHUB_RUN_ATTEMPT:-0}"
wait_max="${BACKUP_WAIT_SECONDS:-1500}"
poll="${BACKUP_POLL_SECONDS:-15}"

gh workflow run backup.yml -R "$repo" -f request_id="$rid" >/dev/null 2>&1 || {
  echo "::error::Nepavyko paprašyti atsarginės kopijos privačioje saugykloje (patikrink BACKUP_DISPATCH_TOKEN ir BACKUP_REPO)." >&2
  exit 1
}

# the run has the request id in its title; it appears after a few seconds
run_id=""
for _ in $(seq 1 30); do
  sleep "$poll"
  run_id="$(gh run list -R "$repo" --workflow backup.yml --event workflow_dispatch --limit 30 --json databaseId,displayTitle \
    --jq ".[] | select(.displayTitle | contains(\"$rid\")) | .databaseId" 2>/dev/null | head -n 1 || true)"
  [ -n "$run_id" ] && break
done
if [ -z "$run_id" ]; then echo "::error::Atsarginės kopijos paleidimas neatsirado privačioje saugykloje." >&2; exit 1; fi

waited=0
while :; do
  info="$(gh run view "$run_id" -R "$repo" --json status,conclusion --jq '.status + " " + (.conclusion // "")' 2>/dev/null || true)"
  case "$info" in
    "completed success") echo "Atsarginė kopija privačioje saugykloje padaryta."; exit 0 ;;
    completed*) echo "::error::Atsarginė kopija privačioje saugykloje nepavyko: migracijos netaikomos." >&2; exit 1 ;;
  esac
  if [ "$waited" -ge "$wait_max" ]; then echo "::error::Atsarginė kopija neužbaigta per $wait_max s: migracijos netaikomos." >&2; exit 1; fi
  sleep "$poll"; waited=$((waited + poll))
done
