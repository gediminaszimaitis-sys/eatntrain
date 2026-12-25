// Which fixed days written in the test fixtures can collide with the moving day windows of the API tests?
//
// The API tests log-meal.test.mjs / diary-flow.test.mjs count days back from "today" (Vilnius):
//   log-meal   today-(30-n)  -> days  today-29 .. today-1   (an upper bound: the tests use n = 1 .. about 10; any n <= 29 is covered)
//   diary-flow today-(55-n)  -> days  today-54 .. today-26
//   export     today         -> day   today
// A fixed day in a fixture that is NOT rolled back (the seed, scripts/test-json-copy.sh, scripts/test-restore-usda.sh and the API tests
// themselves) collides on every "today" for which that day falls in a window: the tests then see a stray row.
// The windows only move FORWARD, so a fixed PAST day (before the first day the tests can run) never collides again; a fixed day in the near
// future collides later; days like 2090-xx are outside the five-year horizon below on purpose.
//
//   node scripts/api-test-day-collisions.mjs                 list the collisions of the fixture files (exit 1 if there are any)
//   node scripts/api-test-day-collisions.mjs --date 2026-12-02   the same for one fixed day (for example the old fixture day)
//   TEST_TODAY=2026-12-26 node ...                           pretend that "today" is a different day (first day of the horizon)
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { addDays, testToday } from '../supabase/tests/support/test-days.mjs';

export const WINDOWS = [
  { name: 'log-meal.test.mjs', from: -29, to: -1 },
  { name: 'diary-flow.test.mjs', from: -54, to: -26 },
  { name: 'export.test.mjs', from: 0, to: 0 },
];
export const HORIZON_DAYS = 5 * 365;

/** For one fixed day: the runs of "today" values (inside the horizon) for which it falls into a window. */
export function collisions(fixedDay, start, horizon = HORIZON_DAYS) {
  const out = [];
  for (const w of WINDOWS) {
    let run = null;
    for (let i = 0; i <= horizon; i += 1) {
      const today = addDays(start, i);
      const hit = fixedDay >= addDays(today, w.from) && fixedDay <= addDays(today, w.to);
      if (hit && !run) run = { window: w.name, first: today, last: today };
      else if (hit) run.last = today;
      else if (run) { out.push(run); run = null; }
    }
    if (run) out.push(run);
  }
  return out;
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DAY = /\b(20\d\d-[01]\d-[0-3]\d)\b/g;
export function fixtureFiles() {
  const tests = readdirSync(join(root, 'supabase', 'tests')).filter((f) => f.endsWith('.test.mjs')).map((f) => join('supabase', 'tests', f));
  return ['supabase/seed.sql', 'scripts/test-json-copy.sh', 'scripts/test-restore-usda.sh', ...tests];
}

/**
 * The days a file writes into the DIARY (log_entries). Comments are ignored. In SQL and shell files only the statements that
 * mention log_entries count (the same file may also write water, usage or request-limit rows on other days: they are not diary days).
 * In the API test files (.mjs) every day written counts.
 */
export function diaryDaysOf(file, text) {
  const code = text.split('\n').filter((l) => !/^\s*(#|--|\/\/)/.test(l)).join('\n');
  if (file.endsWith('.mjs')) return code.match(DAY) ?? [];
  return code.split(';').filter((st) => /log_entries/.test(st)).flatMap((st) => st.match(DAY) ?? []);
}

export function scan(start) {
  const found = [];
  for (const file of fixtureFiles()) {
    const days = new Set(diaryDaysOf(file, readFileSync(join(root, file), 'utf8')));
    for (const day of [...days].sort()) {
      if (Number.isNaN(Date.parse(`${day}T00:00:00Z`))) continue;
      for (const c of collisions(day, start)) found.push({ file, day, ...c });
    }
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const start = testToday();
  const i = process.argv.indexOf('--date');
  const rows = i > 0
    ? collisions(process.argv[i + 1], start).map((c) => ({ file: '(--date)', day: process.argv[i + 1], ...c }))
    : scan(start);
  console.log(`first "today" looked at: ${start}; horizon ${HORIZON_DAYS} days`);
  if (!rows.length) console.log('no fixed day of the fixture files falls into a window of the API tests');
  for (const r of rows) console.log(`COLLISION ${r.file} fixed day ${r.day} is inside the window of ${r.window} when today = ${r.first} .. ${r.last}`);
  process.exit(rows.length ? 1 : 0);
}
