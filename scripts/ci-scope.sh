#!/usr/bin/env bash
# Is this PULL REQUEST only under docs/? Prints docs_only=true or docs_only=false.
# Usage: scripts/ci-scope.sh <event> <base commit> <head commit>
# Safety rules (a test with a real temporary git repository checks them):
#  - only a pull_request can be "docs only"; a push (main) ALWAYS runs everything, whatever it changed, because the automatic
#    migration after a green main run applies every migration not yet applied, also an earlier, failed one;
#  - --no-renames: a file moved from supabase/ or src/ into docs/ shows BOTH paths (the old one is not hidden);
#  - anything that cannot be worked out (missing commit, empty diff, failing git) is "not only docs".
set -uo pipefail
event="${1:-}"; base="${2:-}"; head="${3:-}"
docs_only=false
files=""
if [ "$event" = "pull_request" ] && [ -n "$base" ] && [ -n "$head" ]; then
  files="$(git diff --name-only --no-renames "$base...$head" 2>/dev/null)" || files=""
  if [ -n "$files" ] && ! printf '%s\n' "$files" | grep -qvE '^docs/'; then docs_only=true; fi
fi
echo "Changed files:" >&2
printf '%s\n' "$files" >&2
echo "docs_only=$docs_only"
