/**
 * scripts/functions-changed.mjs decides whether the Edge Functions are published. It must compare with the LAST PUBLISHED commit
 * (not only the last commit), so a functions change in a commit whose `check` was red is not lost. Real git repositories in a
 * temporary folder; the GitHub answers are made up. The script is an ES module, so it is run in a child process.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(__dirname, '..', '..', 'scripts', 'functions-changed.mjs');

function run(code: string, cwd?: string) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}
const imp = `import * as m from ${JSON.stringify('file://' + script)};`;

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}
function commit(cwd: string, file: string, text: string) {
  mkdirSync(join(cwd, file, '..'), { recursive: true });
  writeFileSync(join(cwd, file), text);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', text);
  return git(cwd, 'rev-parse', 'HEAD');
}

describe('findLastPublishedSha', () => {
  const find = (runs: unknown[], jobs: Record<number, unknown>) =>
    run(`${imp} const jobs=${JSON.stringify(jobs)}; console.log(JSON.stringify(await m.findLastPublishedSha(${JSON.stringify(runs)}, async (id)=>{ if(!jobs[id]) throw new Error('x'); return jobs[id]; })));`);
  const pub = (c: string) => [{ steps: [{ name: 'Publish the functions (photo-log, barcode-lookup, health-import)', conclusion: c }] }];

  it('skips runs where the publish step was skipped and takes the latest that really published', () => {
    const runs = [
      { id: 3, conclusion: 'success', head_sha: 'c' },
      { id: 2, conclusion: 'success', head_sha: 'b' },
      { id: 1, conclusion: 'success', head_sha: 'a' },
    ];
    expect(find(runs, { 3: pub('skipped'), 2: pub('success'), 1: pub('success') })).toBe('b');
  });
  it('ignores failed runs and runs it cannot read; none -> null', () => {
    const runs = [
      { id: 3, conclusion: 'failure', head_sha: 'c' },
      { id: 2, conclusion: 'success', head_sha: 'b' },
    ];
    expect(find(runs, { 3: pub('success') })).toBeNull();
    expect(find([], {})).toBeNull();
  });
});

describe('decide with real git', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fnchg-'));
    git(dir, 'init', '-q');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const decide = (event: string, base: string | null) =>
    run(`${imp} console.log(JSON.stringify(m.decide({event:${JSON.stringify(event)}, baseSha:${JSON.stringify(base)}, diffNames:m.gitDiffNames})));`, dir);

  it('a change only in the last commit -> publish', () => {
    const base = commit(dir, 'README.md', 'one');
    commit(dir, 'supabase/functions/health-import/index.ts', 'fn');
    expect(decide('workflow_run', base).yes).toBe(true);
  });
  it('a change in an OLDER commit (the check of that commit was red, the next commit changed nothing there) -> still publish', () => {
    const base = commit(dir, 'README.md', 'one');
    commit(dir, 'supabase/functions/health-import/index.ts', 'fn');
    commit(dir, 'scripts/x.sh', 'test fix');
    expect(decide('workflow_run', base).yes).toBe(true);
  });
  it('config.toml counts too', () => {
    const base = commit(dir, 'README.md', 'one');
    commit(dir, 'supabase/config.toml', 'x');
    expect(decide('workflow_run', base).yes).toBe(true);
  });
  it('nothing changed since the last published commit -> skip', () => {
    commit(dir, 'supabase/functions/photo-log/index.ts', 'old');
    const base = commit(dir, 'README.md', 'one');
    commit(dir, 'docs/a.md', 'two');
    commit(dir, 'src/b.ts', 'three');
    const r = decide('workflow_run', base);
    expect(r.yes).toBe(false);
    expect(r.reason).toMatch(/nothing to publish/);
  });
  it('no earlier published commit -> publish', () => {
    commit(dir, 'README.md', 'one');
    expect(decide('workflow_run', null).yes).toBe(true);
  });
  it('the last published commit cannot be found (no remote, unknown sha) -> publish', () => {
    commit(dir, 'README.md', 'one');
    expect(decide('workflow_run', 'a'.repeat(40)).yes).toBe(true);
    expect(decide('workflow_run', 'not-a-sha').yes).toBe(true);
  });
  it('started by hand -> always publish', () => {
    const base = commit(dir, 'README.md', 'one');
    expect(decide('workflow_dispatch', base).yes).toBe(true);
  });
});
