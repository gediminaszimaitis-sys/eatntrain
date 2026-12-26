// Day helpers shared by the API tests (GitHub Actions job "database").
// - testToday(): the "today" the day windows count back from. Normally the real day in Europe/Vilnius; set TEST_TODAY=YYYY-MM-DD
//   to run the same tests as if it were that day (this is how a date-dependent failure is reproduced without waiting for the date).
// - expectCount(): a count assertion about ONE day that, when it fails, lists the rows that exist for that day for the signed-in person,
//   so a stray row (and which test or script left it) is visible in the failure itself.
import assert from 'node:assert/strict';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function testToday(env = process.env, now = new Date()) {
  const forced = env.TEST_TODAY;
  if (forced !== undefined && forced !== '') {
    assert.ok(ISO_DAY.test(forced) && !Number.isNaN(Date.parse(`${forced}T00:00:00Z`)), `TEST_TODAY must be a day like 2026-12-26, got "${forced}"`);
    return forced;
  }
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vilnius' }).format(now);
}

/** `today` moved by `days` (negative = back). Pure calendar arithmetic on YYYY-MM-DD. */
export function addDays(today, days) {
  const t = new Date(`${today}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

/** The rows the signed-in person has on a day, as readable text (never throws). */
export async function describeDayRows(client, day) {
  try {
    const { data, error } = await client
      .from('log_entries')
      .select('id, client_id, batch_id, local_date, created_at, deleted_at, name, method')
      .eq('local_date', day)
      .order('created_at', { ascending: true });
    if (error) return `(could not read the rows of ${day}: ${error.message})`;
    if (!data.length) return `(no rows on ${day} for this person)`;
    return data
      .map((r) => `  id=${r.id} client_id=${r.client_id} batch_id=${r.batch_id} local_date=${r.local_date} created_at=${r.created_at} deleted_at=${r.deleted_at} name=${JSON.stringify(r.name)} method=${r.method}`)
      .join('\n');
  } catch (e) {
    return `(could not read the rows of ${day}: ${e?.message ?? e})`;
  }
}

/** Like assert.equal(actual, expected), but a failure lists the day's rows. The extra query runs only when the check fails. */
export async function expectCount(client, day, actual, expected, label = 'rows on the day') {
  if (actual === expected) return;
  const rows = await describeDayRows(client, day);
  throw new assert.AssertionError({
    message: `${label}: day ${day}: expected ${expected}, got ${actual}.\nRows that exist for this person on ${day}:\n${rows}\n(An extra row on a day this test thinks is its own usually comes from an EARLIER step in the same database: see scripts/check-api-test-days.sh.)`,
    actual,
    expected,
    operator: 'strictEqual',
  });
}
