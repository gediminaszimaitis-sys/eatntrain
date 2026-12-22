#!/usr/bin/env bash
# Deletes what must not become public with the repository: the OLD Actions runs and artifacts that touched the real database
# (backups, migrations, function publishing) and the Cloudflare bot's comments on pull requests (they carry a link with the Cloudflare
# account id). When a repository goes public, every old log, artifact and comment becomes public with it. Run it on YOUR computer
# (needs the GitHub command-line tool "gh", signed in with: gh auth login). It lists first; it deletes only with --yes.
# Usage:  scripts/clean-before-public.sh OWNER/REPO            (list only)
#         scripts/clean-before-public.sh OWNER/REPO --yes      (delete)
# Deleted: every artifact named eatntrain-backup* ; every run of the workflows backup.yml, db-migrate.yml, db-auto-migrate.yml,
# functions-deploy.yml; every comment of the bot cloudflare-workers-and-pages[bot]. Kept: runs and e2e screenshots of "check" (fictional data only).
set -euo pipefail

repo="${1:?Usage: clean-before-public.sh OWNER/REPO [--yes]}"
yes="${2:-}"

artifacts="$(gh api --paginate "repos/$repo/actions/artifacts?per_page=100" --jq '.artifacts[] | select(.name | startswith("eatntrain-backup")) | .id')"
runs=""
for wf in backup.yml db-migrate.yml db-auto-migrate.yml functions-deploy.yml; do
  ids="$(gh api --paginate "repos/$repo/actions/workflows/$wf/runs?per_page=100" --jq '.workflow_runs[] | select(.status == "completed") | .id' 2>/dev/null || true)"
  runs="$runs"$'\n'"$ids"
done
runs="$(printf '%s\n' "$runs" | sed '/^$/d')"
comments="$(gh api --paginate "repos/$repo/issues/comments?per_page=100" --jq '.[] | select(.user.login == "cloudflare-workers-and-pages[bot]") | .id')"

echo "Backup artifacts to delete: $(printf '%s\n' "$artifacts" | sed '/^$/d' | wc -l | tr -d ' ')"
echo "Runs to delete (backup, migrations, function publishing): $(printf '%s\n' "$runs" | sed '/^$/d' | wc -l | tr -d ' ')"
echo "Cloudflare bot comments to delete: $(printf '%s\n' "$comments" | sed '/^$/d' | wc -l | tr -d ' ')"
if [ "$yes" != "--yes" ]; then echo "Nothing deleted. Add --yes to delete."; exit 0; fi

for id in $artifacts; do gh api -X DELETE "repos/$repo/actions/artifacts/$id" >/dev/null && echo "artifact $id deleted"; done
for id in $runs; do gh api -X DELETE "repos/$repo/actions/runs/$id" >/dev/null && echo "run $id deleted"; done
for id in $comments; do gh api -X DELETE "repos/$repo/issues/comments/$id" >/dev/null && echo "comment $id deleted"; done
echo "Done. Run the script again without --yes: all three numbers should be 0 (runs that are still running are skipped)."
