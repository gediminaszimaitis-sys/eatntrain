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
    expect(r.stdout.split('\n').filter(Boolean)).toEqual([`::add-mask::${url}`, '::add-mask::Sup3rSecretPass']);
  });

  it('prints nothing when the secret is not set', () => {
    const r = run(mask, [], { SUPABASE_DB_URL: '' });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
  });
});
