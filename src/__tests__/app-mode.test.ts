import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { resolveMode } from '@/config/app-mode';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { checkLiveEnv, planBuild, findLeaks, secretValues } = require('../../scripts/lib/build-plan.cjs');

const KEY = 'sb_publishable_abcdefghijklmnop';
const URL = 'https://abcdwxyz.supabase.co';
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (role: string) => `${b64({ alg: 'ES256' })}.${b64({ role })}.signature`;

describe('app mode', () => {
  it('is "sketch" only when the sketch switch is on, and then ignores the database settings', () => {
    expect(resolveMode({ eskizai: '1' })).toEqual({ kind: 'sketch' });
    expect(resolveMode({ eskizai: '1', url: URL, key: KEY })).toEqual({ kind: 'sketch' });
  });

  it('is "live" with a https address and a publishable key', () => {
    expect(resolveMode({ url: URL, key: KEY })).toEqual({ kind: 'live', url: URL, key: KEY });
    expect(resolveMode({ url: ` ${URL}/ `, key: KEY })).toMatchObject({ kind: 'live', url: URL });
    expect(resolveMode({ url: URL, key: jwt('anon') })).toMatchObject({ kind: 'live' });
  });

  it('allows plain http only for this computer', () => {
    expect(resolveMode({ url: 'http://127.0.0.1:54321', key: KEY })).toMatchObject({ kind: 'live' });
    expect(resolveMode({ url: 'http://localhost:54321', key: KEY })).toMatchObject({ kind: 'live' });
    expect(resolveMode({ url: 'http://example.com', key: KEY })).toEqual({
      kind: 'misconfigured',
      problems: [{ name: 'EXPO_PUBLIC_SUPABASE_URL', kind: 'invalid' }],
    });
  });

  it('shows what is missing and never falls back to the sketches', () => {
    expect(resolveMode({})).toEqual({
      kind: 'misconfigured',
      problems: [
        { name: 'EXPO_PUBLIC_SUPABASE_URL', kind: 'missing' },
        { name: 'EXPO_PUBLIC_SUPABASE_KEY', kind: 'missing' },
      ],
    });
    expect(resolveMode({ eskizai: '', url: URL })).toEqual({
      kind: 'misconfigured',
      problems: [{ name: 'EXPO_PUBLIC_SUPABASE_KEY', kind: 'missing' }],
    });
    expect(resolveMode({ eskizai: '0', url: URL, key: KEY }).kind).toBe('live');
  });

  it('refuses a secret key and a key of an unknown kind', () => {
    expect(resolveMode({ url: URL, key: 'sb_secret_abcdefghijkl' })).toEqual({
      kind: 'misconfigured',
      problems: [{ name: 'EXPO_PUBLIC_SUPABASE_KEY', kind: 'secret' }],
    });
    expect(resolveMode({ url: URL, key: jwt('service_role') })).toMatchObject({
      problems: [{ name: 'EXPO_PUBLIC_SUPABASE_KEY', kind: 'secret' }],
    });
    expect(resolveMode({ url: URL, key: 'whatever' })).toMatchObject({
      problems: [{ name: 'EXPO_PUBLIC_SUPABASE_KEY', kind: 'invalid' }],
    });
    expect(resolveMode({ url: 'not a url', key: KEY })).toMatchObject({
      problems: [{ name: 'EXPO_PUBLIC_SUPABASE_URL', kind: 'invalid' }],
    });
    expect(resolveMode({ url: `${URL}/rest/v1`, key: KEY }).kind).toBe('misconfigured');
  });
});

describe('build plan (scripts/lib/build-plan.cjs)', () => {
  const cases: [string, string | undefined, string | undefined][] = [
    ['good', URL, KEY],
    ['both missing', undefined, undefined],
    ['url only', URL, undefined],
    ['http remote', 'http://example.com', KEY],
    ['secret key', URL, 'sb_secret_abcdefghijkl'],
    ['service_role jwt', URL, jwt('service_role')],
    ['anon jwt', URL, jwt('anon')],
    ['unknown key', URL, 'abc'],
    ['url with path', `${URL}/x`, KEY],
    ['garbage url', 'nope', KEY],
  ];
  it.each(cases)('agrees with the app on: %s', (_name, url, key) => {
    const app = resolveMode({ url, key });
    const problems = checkLiveEnv({ EXPO_PUBLIC_SUPABASE_URL: url, EXPO_PUBLIC_SUPABASE_KEY: key });
    expect(problems.length === 0).toBe(app.kind === 'live');
  });

  it('needs an explicit target, or the Cloudflare branch', () => {
    expect(planBuild({ argv: [], env: {} }).errors).toHaveLength(1);
    expect(planBuild({ argv: [], env: { WORKERS_CI_BRANCH: 'main', EXPO_PUBLIC_SUPABASE_URL: URL, EXPO_PUBLIC_SUPABASE_KEY: KEY } }).target).toBe('production');
    expect(planBuild({ argv: [], env: { WORKERS_CI_BRANCH: 'claude/x' } }).target).toBe('preview');
    expect(planBuild({ argv: ['--target=preview'], env: { WORKERS_CI_BRANCH: 'main' } }).target).toBe('preview');
  });

  it('builds a preview with no address and no key, whatever the environment has', () => {
    const plan = planBuild({ argv: ['--target=preview'], env: { EXPO_PUBLIC_SUPABASE_URL: URL, EXPO_PUBLIC_SUPABASE_KEY: KEY } });
    expect(plan.errors).toEqual([]);
    expect(plan.overrides).toEqual({ EXPO_PUBLIC_ESKIZAI: '1', EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_KEY: '' });
  });

  it('refuses a production build without settings, with a secret key, or with the sketch switch on', () => {
    expect(planBuild({ argv: ['--target=production'], env: {} }).errors.length).toBeGreaterThan(0);
    const secret = planBuild({ argv: ['--target=production'], env: { EXPO_PUBLIC_SUPABASE_URL: URL, EXPO_PUBLIC_SUPABASE_KEY: 'sb_secret_abcdefghijkl' } });
    expect(secret.errors.join(' ')).toMatch(/SLAPTAS/);
    const sketch = planBuild({ argv: ['--target=production'], env: { EXPO_PUBLIC_SUPABASE_URL: URL, EXPO_PUBLIC_SUPABASE_KEY: KEY, EXPO_PUBLIC_ESKIZAI: '1' } });
    expect(sketch.errors.join(' ')).toMatch(/ESKIZAI/);
    const ok = planBuild({ argv: ['--target=production'], env: { EXPO_PUBLIC_SUPABASE_URL: URL, EXPO_PUBLIC_SUPABASE_KEY: KEY } });
    expect(ok.errors).toEqual([]);
    expect(ok.overrides).toEqual({ EXPO_PUBLIC_ESKIZAI: '' });
  });

  it('finds secret-looking values inside built files', () => {
    const env = { SUPABASE_DB_URL: 'postgresql://postgres.x:hunter2hunter2@pooler:5432/postgres', HOME: '/root', MY_TOKEN: 'short' };
    const secrets = secretValues(env);
    expect(secrets.map((s: { name: string }) => s.name)).toEqual(['SUPABASE_DB_URL']);
    expect(findLeaks([{ path: 'dist/a.js', text: 'var a=1' }], secrets)).toEqual([]);
    expect(findLeaks([{ path: 'dist/a.js', text: `x="${env.SUPABASE_DB_URL}"` }], secrets)).toHaveLength(1);
  });
});

describe('npm run build:web on another branch', () => {
  const run = (env: Record<string, string>) => {
    const r = spawnSync('npm', ['run', '--silent', 'build:web', '--', '--plan'], {
      cwd: resolve(__dirname, '../..'),
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } as unknown as NodeJS.ProcessEnv,
    });
    return { code: r.status, out: r.stdout.trim(), err: r.stderr };
  };
  const live = { EXPO_PUBLIC_SUPABASE_URL: URL, EXPO_PUBLIC_SUPABASE_KEY: KEY };

  it('never makes the real version on a branch other than main, even with --target=production', () => {
    const r = run({ ...live, WORKERS_CI_BRANCH: 'claude/anything' });
    expect(r.code).toBe(0);
    const plan = JSON.parse(r.out);
    expect(plan.target).toBe('preview');
    expect(plan.overrides).toEqual({ EXPO_PUBLIC_ESKIZAI: '1', EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_KEY: '' });
  });

  it('still makes the real version on main', () => {
    const r = run({ ...live, WORKERS_CI_BRANCH: 'main' });
    expect(JSON.parse(r.out).target).toBe('production');
  });

  it('stops on main when the address or key is missing', () => {
    expect(run({ WORKERS_CI_BRANCH: 'main' }).code).toBe(1);
  });

  it('planBuild ignores --target=production off main', () => {
    expect(planBuild({ argv: ['--target=production'], env: { ...live, WORKERS_CI_BRANCH: 'feature' } }).target).toBe('preview');
  });
});
