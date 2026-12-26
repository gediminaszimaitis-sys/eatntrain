/**
 * The API tests (supabase/tests/*.test.mjs) count days back from "today". A fixed day written into a fixture that is not rolled back
 * (the seed, scripts/test-json-copy.sh, ...) will sooner or later fall into those windows and make the tests fail on that calendar day.
 * This runs the detector (scripts/api-test-day-collisions.mjs) and checks the day helpers. Only made-up days are used.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(__dirname, '..', '..');
const run = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [join(root, 'scripts', 'api-test-day-collisions.mjs'), ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });

describe('fixed days in the test fixtures', () => {
  it('no fixed diary day of a fixture falls into a window of the API tests in the next five years', () => {
    const r = run([]);
    expect(r.stdout).toContain('no fixed day');
    expect(r.status).toBe(0);
  });

  it('holds for any starting day the tests may run on (the windows only move forward)', () => {
    for (const today of ['2026-12-26', '2027-06-01', '2028-02-29']) {
      const r = run([], { TEST_TODAY: today });
      expect(r.stdout).toContain(`first "today" looked at: ${today}`);
      expect(r.status).toBe(0);
    }
  });

  it('the detector does find the day that broke the job (2026-12-02 from 2026-12-26 on) and a day in the near future', () => {
    // the windows used here are upper bounds (every day the tests could reach), so "today" runs from the first day of the horizon
    const old = run(['--date', '2026-12-02'], { TEST_TODAY: '2026-12-20' });
    expect(old.status).toBe(1);
    expect(old.stdout).toMatch(/COLLISION .*2026-12-02 is inside the window of log-meal.test.mjs when today = 2026-12-20 \.\. 2026-12-31/);
    expect(run(['--date', '2026-12-02'], { TEST_TODAY: '2027-02-01' }).status).toBe(0); // later start: the day is behind the windows for good
    const future = run(['--date', '2027-05-10'], { TEST_TODAY: '2026-12-20' });
    expect(future.status).toBe(1);
    expect(future.stdout).toMatch(/window of log-meal.test.mjs when today = 2027-05-11 \.\. 2027-06-08/);
  });

  it('a day in the past or far ahead never collides', () => {
    expect(run(['--date', '2026-03-10'], { TEST_TODAY: '2026-12-20' }).status).toBe(0);
    expect(run(['--date', '2090-01-01'], { TEST_TODAY: '2026-12-20' }).status).toBe(0);
  });

  it('TEST_TODAY must be a real day', () => {
    expect(run([], { TEST_TODAY: '2026-13-45' }).status).not.toBe(0);
    expect(run([], { TEST_TODAY: 'tomorrow' }).status).not.toBe(0);
  });
});

describe('the guard script of the database job', () => {
  const script = readFileSync(join(root, 'scripts', 'check-api-test-days.sh'), 'utf8');
  const workflow = readFileSync(join(root, '.github', 'workflows', 'check.yml'), 'utf8');

  it('only reads, and looks at not-deleted rows in the Vilnius window', () => {
    expect(script).toMatch(/deleted_at is null/);
    expect(script).toMatch(/public\.vilnius_today\(\)/);
    expect(script).not.toMatch(/\b(insert into|update public|delete from|truncate|drop )/i);
  });

  it('runs in the job "database" after the JSON copy test and before npm run test:db', () => {
    const copy = workflow.indexOf('scripts/test-json-copy.sh');
    const guard = workflow.indexOf('scripts/check-api-test-days.sh');
    const api = workflow.indexOf('npm run test:db');
    expect(copy).toBeGreaterThan(0);
    expect(guard).toBeGreaterThan(copy);
    expect(api).toBeGreaterThan(guard);
  });
});
