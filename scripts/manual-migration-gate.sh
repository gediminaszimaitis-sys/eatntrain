#!/usr/bin/env bash
# The gate in front of the MANUAL migration ("Migracijos į tikrą bazę") when it is about to APPLY (TAIKYTI + the right code).
# Decides whether a backup of the real database is guaranteed, in this order:
#   * the repository is PRIVATE                         -> passes (as before: the owner's own repository, artifacts are private)
#   * the repository is PUBLIC and BACKUP_REPO is set   -> the private backup repository makes the copy NOW and this waits for it
#                                                          (the word below is refused: that shortcut is only for the time without that repository)
#   * the repository is PUBLIC and BACKUP_REPO is empty -> passes ONLY when the word KOPIJA_PAS_MANE was typed AND today (UTC) is on or
#                                                          before 2027-02-28: the owner says he made the copy himself (CSV export from the
#                                                          Supabase dashboard). The log and the summary say so in plain words.
#   * anything else (cannot tell, wrong word, after the date)   -> stops, nothing is applied
# Env: GH_TOKEN (the job's token: only to ask whether this repository is private), GITHUB_REPOSITORY (Actions), OWNER_BACKUP_WORD (what
# was typed), BACKUP_REPO (variable), BACKUP_DISPATCH_TOKEN (secret; only used to ask the private backup repository). GATE_TODAY only for
# tests (YYYY-MM-DD).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
word="${OWNER_BACKUP_WORD:-}"
backup_repo="${BACKUP_REPO:-}"
today="${GATE_TODAY:-$(date -u +%Y-%m-%d)}"
last_day="2027-02-28"
repo="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY missing}"

summary() { if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then printf '%s\n' "$@" >> "$GITHUB_STEP_SUMMARY"; fi; }

private="$(gh api "repos/$repo" --jq .private 2>/dev/null || true)"
case "$private" in
  true) echo "Saugykla privati: atskiro patvirtinimo dėl kopijos nereikia."; exit 0 ;;
  false) ;;
  *) echo "::error::Nepavyko patikrinti, ar saugykla privati: migracija netaikoma." >&2; exit 1 ;;
esac

if [ -n "$backup_repo" ]; then
  if [ -n "$word" ]; then
    echo "::error::Nustatytas BACKUP_REPO: laukelio „Kopiją padariau pats“ naudoti nebegalima. Palik jį tuščią; kopiją padarys privati atsarginių kopijų saugykla." >&2
    exit 1
  fi
  echo "Saugykla vieša, BACKUP_REPO nustatytas: kopiją daro privati atsarginių kopijų saugykla."
  GH_TOKEN="${BACKUP_DISPATCH_TOKEN:-}" exec "$here/request-private-backup.sh"
fi

if [ "$word" != "KOPIJA_PAS_MANE" ]; then
  echo "::error::Saugykla vieša, o privačios kopijų saugyklos (BACKUP_REPO) nėra: migracija netaikoma. Jei kopiją pasidarei pats, paleisk iš naujo ir lauke „Kopiją padariau pats“ įrašyk KOPIJA_PAS_MANE." >&2
  exit 1
fi
if [[ ! "$today" < "2027-03-01" ]]; then
  echo "::error::Laikinas kelias „KOPIJA_PAS_MANE“ galiojo iki $last_day. Nustatyk BACKUP_REPO ir privačią kopijų saugyklą." >&2
  exit 1
fi

echo "::warning::GitHub kopijos NĖRA. Savininkas patvirtino (KOPIJA_PAS_MANE), kad kopiją pasidarė pats savo kompiuteryje prieš šį taikymą."
summary "## Kopiją darė savininkas" "" \
  "GitHub atsarginės kopijos šiam taikymui **nėra**. Paleisdamas darbą savininkas įvedė \`KOPIJA_PAS_MANE\`, tuo patvirtindamas, kad kopiją (CSV eksportą iš Supabase skydelio) pasidarė pats savo kompiuteryje. Laikinas kelias galioja iki $last_day ir tik kol nenustatytas \`BACKUP_REPO\`."
exit 0
