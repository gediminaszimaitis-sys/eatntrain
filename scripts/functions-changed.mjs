// Decides whether the Edge Functions must be published (workflow "Edge Functions į tikrą projektą", step "Did the functions change?").
//
// The old rule looked only at the LAST commit. A functions change in a commit whose `check` was red was never published, and the next
// green commit (which changed nothing there) skipped too: the change was lost. The rule now compares the commit with the LAST commit
// that was really published (a run of that workflow whose step "Publish the functions" succeeded). Not known / not reachable -> publish.
//
// Pure functions (tested in src/__tests__/functions-changed.test.ts) + a small command line that talks to the GitHub API and git.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

export const PUBLISH_STEP = 'Publish the functions';
export const WATCHED = ['supabase/functions', 'supabase/config.toml'];

/** Newest-first list of runs -> head_sha of the latest run that really published, or null. getJobs(runId) -> [{steps:[{name,conclusion}]}] */
export async function findLastPublishedSha(runs, getJobs) {
  for (const run of runs) {
    if (run.conclusion !== 'success') continue;
    let jobs;
    try {
      jobs = await getJobs(run.id);
    } catch {
      continue; // cannot read this run: look at an older one (the worst case is publishing once more)
    }
    const published = (jobs || []).some((j) => (j.steps || []).some((s) => String(s.name).startsWith(PUBLISH_STEP) && s.conclusion === 'success'));
    if (published) return run.head_sha;
  }
  return null;
}

/**
 * -> { yes: boolean, reason: string }
 * diffNames(baseSha) -> list of changed paths between baseSha and HEAD, or null when baseSha cannot be used (not reachable).
 */
export function decide({ event, baseSha, diffNames }) {
  if (event === 'workflow_dispatch') return { yes: true, reason: 'started by hand: publish' };
  if (!baseSha) return { yes: true, reason: 'no earlier published commit found: publish' };
  const names = diffNames(baseSha);
  if (names === null) return { yes: true, reason: `the last published commit ${baseSha.slice(0, 7)} is not reachable: publish` };
  const hit = names.filter((n) => WATCHED.some((w) => n === w || n.startsWith(`${w}/`)));
  if (hit.length > 0) return { yes: true, reason: `changed since the last published commit ${baseSha.slice(0, 7)}: ${hit.length} file(s)` };
  return { yes: false, reason: `nothing changed under supabase/functions since the last published commit ${baseSha.slice(0, 7)}: nothing to publish` };
}

function git(args) {
  const r = spawnSync('git', args, { encoding: 'utf8' });
  return { ok: r.status === 0, out: r.stdout || '' };
}

export function gitDiffNames(baseSha) {
  if (!/^[0-9a-f]{40}$/.test(baseSha)) return null;
  if (!git(['cat-file', '-e', `${baseSha}^{commit}`]).ok) {
    if (!git(['fetch', '--no-tags', '--depth=1', 'origin', baseSha]).ok) return null;
  }
  const d = git(['diff', '--name-only', baseSha, 'HEAD', '--', ...WATCHED]);
  return d.ok ? d.out.split('\n').filter(Boolean) : null;
}

async function api(path, token) {
  const res = await fetch(`https://api.github.com/${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}`);
  return res.json();
}

async function main() {
  const event = process.env.EVENT_NAME || '';
  let baseSha = null;
  if (event !== 'workflow_dispatch') {
    const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, WORKFLOW_FILE: file = 'functions-deploy.yml' } = process.env;
    try {
      const { workflow_runs: runs } = await api(`repos/${repo}/actions/workflows/${file}/runs?status=success&per_page=30`, token);
      baseSha = await findLastPublishedSha(runs, async (id) => (await api(`repos/${repo}/actions/runs/${id}/jobs?per_page=10`, token)).jobs);
    } catch (e) {
      console.log(`Could not read the earlier runs (${e.message}): publish.`);
    }
  }
  const { yes, reason } = decide({ event, baseSha, diffNames: gitDiffNames });
  console.log(reason);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `yes=${yes}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.log(`Unexpected error (${e.message}): publish.`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'yes=true\n');
  });
}
