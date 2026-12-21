/**
 * Runs the real backup helper scripts (the same ones the weekly workflow and the restore test in CI run)
 * against real gpg, in a throw-away GnuPG home.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(__dirname, '..', '..');
const verify = join(root, 'scripts', 'verify-backup-file.sh');
const mask = join(root, 'scripts', 'mask-db-url.sh');
const hasGpg = spawnSync('gpg', ['--version']).status === 0;
const describeGpg = hasGpg ? describe : describe.skip;

let dir: string;
let env: NodeJS.ProcessEnv;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'verify-backup-'));
  const home = join(dir, 'gnupg');
  mkdirSync(home, { mode: 0o700 });
  env = { ...process.env, GNUPGHOME: home } as NodeJS.ProcessEnv;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = (script: string, args: string[], extra: Record<string, string> = {}) =>
  spawnSync('bash', [script, ...args], { env: { ...env, ...extra } as NodeJS.ProcessEnv, encoding: 'utf8', input: '', timeout: 30000 });

const encrypted = (name: string) => {
  const plain = join(dir, `${name}.tar`);
  writeFileSync(plain, 'made-up data');
  const out = join(dir, name);
  const r = spawnSync(
    'gpg',
    ['--batch', '--yes', '--quiet', '--pinentry-mode', 'loopback', '--passphrase-fd', '0', '--symmetric', '--cipher-algo', 'AES256', '--output', out, plain],
    { env, input: 'test-only-made-up-passphrase-0123456789', encoding: 'utf8' },
  );
  expect(r.status).toBe(0);
  return out;
};

describeGpg('verify-backup-file.sh', () => {
  it('accepts a symmetric-encrypted file (gpg itself exits with 2 on it, that is ignored)', () => {
    const f = encrypted('good.tar.gpg');
    const gpg = spawnSync('gpg', ['--batch', '--no-tty', '--list-packets', f], { env, input: '', encoding: 'utf8' });
    expect(gpg.status).not.toBe(0); // the very problem seen in the real run
    const r = run(verify, [f]);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/OK, encrypted: good\.tar\.gpg/);
  });

  it('rejects an unencrypted file even if it is named .tar.gpg', () => {
    const f = join(dir, 'plain.tar.gpg');
    writeFileSync(f, 'this is a plain, unencrypted backup with real data in it');
    const r = run(verify, [f]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/not GnuPG-encrypted/);
  });

  it('rejects an empty file', () => {
    const f = join(dir, 'empty.tar.gpg');
    writeFileSync(f, '');
    const r = run(verify, [f]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/empty/);
  });

  it('rejects a stray file with another name, even an encrypted one, and a missing file', () => {
    const stray = encrypted('stray.txt');
    expect(run(verify, [stray]).status).toBe(1);
    expect(run(verify, [join(dir, 'nope.tar.gpg')]).status).toBe(1);
    expect(run(verify, []).status).toBe(2);
  });

  it('rejects the whole list when any file is bad', () => {
    const good = encrypted('good2.tar.gpg');
    const bad = join(dir, 'bad2.tar.gpg');
    writeFileSync(bad, 'plain');
    expect(run(verify, [good, bad]).status).toBe(1);
  });
});

describe('mask-db-url.sh', () => {
  const url = 'postgresql://postgres.abcd:Sup3rSecretPass@aws-0-eu-central-1.pooler.supabase.com:5432/postgres';

  it('masks the whole address and the password itself', () => {
    const r = run(mask, [], { SUPABASE_DB_URL: url });
    expect(r.status).toBe(0);
    const lines = r.stdout.split('\n').filter(Boolean);
    expect(lines.slice(0, 2)).toEqual([`::add-mask::${url}`, '::add-mask::Sup3rSecretPass']);
  });

  it('also masks the host, the user and the project id (this repository is public: the log is public)', () => {
    const real = 'postgresql://postgres.abcdefghijklmnopqrst:Pa%40ss-word-12345@aws-0-eu-north-1.pooler.supabase.com:5432/postgres';
    const r = run(mask, [], { SUPABASE_DB_URL: real });
    const lines = r.stdout.split('\n').filter(Boolean);
    for (const part of [
      real,
      'Pa%40ss-word-12345',
      'Pa@ss-word-12345',
      'postgres.abcdefghijklmnopqrst',
      'abcdefghijklmnopqrst',
      'aws-0-eu-north-1.pooler.supabase.com',
    ]) {
      expect(lines).toContain(`::add-mask::${part}`);
    }
    // the plain word "postgres" and the port are never masked (they would hide ordinary text)
    expect(lines).not.toContain('::add-mask::postgres');
    expect(lines).not.toContain('::add-mask::5432');
  });

  it('prints nothing when the secret is not set', () => {
    const r = run(mask, [], { SUPABASE_DB_URL: '' });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
  });
});

// A fake "gh" in front of PATH: the real GitHub is never called.
const fakeGh = (body: string) => {
  const bin = join(dir, `fakebin-${Math.random().toString(36).slice(2)}`);
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  return { PATH: `${bin}:${process.env.PATH}` };
};

describe('refuse-public-repo.sh', () => {
  const script = join(root, 'scripts', 'refuse-public-repo.sh');

  it('passes only for a private repository', () => {
    const r = run(script, [], { GITHUB_REPOSITORY: 'o/r', ...fakeGh('echo true') });
    expect(r.status).toBe(0);
  });

  it('stops for a public repository and for anything it cannot find out', () => {
    expect(run(script, [], { GITHUB_REPOSITORY: 'o/r', ...fakeGh('echo false') }).status).toBe(1);
    expect(run(script, [], { GITHUB_REPOSITORY: 'o/r', ...fakeGh('exit 1') }).status).toBe(1);
    expect(run(script, [], { GITHUB_REPOSITORY: 'o/r', ...fakeGh('echo') }).status).toBe(1);
  });
});

describe('request-private-backup.sh', () => {
  const script = join(root, 'scripts', 'request-private-backup.sh');
  const fast = { BACKUP_REPO: 'o/backup', GH_TOKEN: 'x', GITHUB_RUN_ID: '77', GITHUB_RUN_ATTEMPT: '1', BACKUP_POLL_SECONDS: '0', BACKUP_WAIT_SECONDS: '0' };
  // a fake gh: "workflow run" works, "run list" finds the run whose title has the request id, "run view" gives the state in $STATE
  const gh = (state: string, dispatchOk = true) =>
    fakeGh(`
case "$1 $2" in
  "workflow run") ${dispatchOk ? 'exit 0' : 'exit 1'} ;;
  "run list") echo 4242 ;;
  "run view") echo "${state}" ;;
esac`);

  it('waits for the private backup and succeeds when it succeeded; prints no repository name', () => {
    const r = run(script, [], { ...fast, ...gh('completed success') });
    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).not.toMatch(/o\/backup|4242/);
  });

  it('fails (so no migration is applied) when the backup failed, did not finish, could not be asked for, or the settings are missing', () => {
    expect(run(script, [], { ...fast, ...gh('completed failure') }).status).toBe(1);
    expect(run(script, [], { ...fast, ...gh('in_progress ') }).status).toBe(1);
    expect(run(script, [], { ...fast, ...gh('completed success', false) }).status).toBe(1);
    expect(run(script, [], { ...fast, BACKUP_REPO: '', ...gh('completed success') }).status).toBe(1);
    expect(run(script, [], { ...fast, GH_TOKEN: '', ...gh('completed success') }).status).toBe(1);
    expect(run(script, [], { ...fast, BACKUP_REPO: 'nosuchformat', ...gh('completed success') }).status).toBe(1);
  });
});
