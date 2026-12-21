#!/usr/bin/env bash
# Stops (exit 1) when THIS repository is public (or when that cannot be found out). Used by the steps that would put an encrypted
# copy of the real database into this repository's Actions artifacts: in a public repository anybody signed in to GitHub can
# download an artifact, so such a copy belongs only to the private backup repository.
# Needs: GH_TOKEN (the job's GITHUB_TOKEN is enough) and GITHUB_REPOSITORY (set by Actions). Prints nothing secret.
set -euo pipefail
repo="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY missing}"
private="$(gh api "repos/$repo" --jq .private 2>/dev/null || true)"
if [ "$private" != "true" ]; then
  echo "::error::Šita saugykla viešo (arba nepavyko patikrinti, ar privati): atsarginių kopijų čia nekuriame. Kopijos daromos privačioje atsarginių kopijų saugykloje (docs/VIESA-SAUGYKLA.md)." >&2
  exit 1
fi
echo "Saugykla privati."
