import { expect, test, type Page } from '@playwright/test';

import { addDays } from '../src/domain/dates';
import { weekOf } from '../src/domain/week-review';
import { formatGrams, formatKcal, formatMl } from '../src/i18n/format';
import { lt } from '../src/i18n/lt';
import { accountBehaviour, type AccountBehaviour, type MeasurementRow } from './fake-account-server';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { minFontSize, vilniusDay } from './helpers';

// A5: "Savaitės apžvalga" in Pokytis, with a made-up server behind the published build. Made-up man: 180 cm, born 1990, loses 0.5 % a week.
test.use({ baseURL: 'http://localhost:8082' });

const t = lt.advisor.weekCard;
const w = lt.advisor.week;
const c = lt.advisor.card;
const TODAY = vilniusDay();
const U = 'aaaaaaaa-0000-4000-8000-000000000001';
const PROFILE = { user_id: U, height_cm: 180, birth_year: 1990, sex: 'male', activity: 'light', goal: 'lose', goal_rate_pct: 0.5 };
const TARGET = { id: 'cccccccc-0000-4000-8000-000000000001', user_id: U, valid_from: addDays(TODAY, -60), kcal: 2200, protein_g: 150, fat_g: 61, carbs_g: 250, water_ml: 2400, reason: 'Apskaičiuota', source: 'auto', inputs: { weight_g: 80000 } };

let seq = 0;
const id = (prefix: string, n: number) => `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const range = (from: string, n: number): string[] => Array.from({ length: n }, (_, i) => addDays(from, i));

/** A flat 80 kg: a weighing every day for the 50 days up to `last`. */
function flatWeights(last: string): MeasurementRow[] {
  const out: MeasurementRow[] = [];
  for (const day of range(addDays(last, -49), 50)) {
    seq += 1;
    out.push({ id: id('eeeeeeee', seq), kind: 'weight', amount: 80000, local_date: day, measured_at: `${day}T06:00:00.000Z`, client_id: id('ffffffff', seq), deleted_at: null });
  }
  return out;
}
/** Three entries a day on `days`: `kcal` in total and `protein` g in total. */
function diary(days: string[], kcal: number, protein: number, state: DiaryBehaviour = diaryBehaviour()): DiaryBehaviour {
  for (const day of days) {
    const k = [Math.round(kcal / 3), Math.round(kcal / 3), kcal - 2 * Math.round(kcal / 3)];
    const p = [Math.round(protein / 3), Math.round(protein / 3), protein - 2 * Math.round(protein / 3)];
    k.forEach((value, i) => {
      seq += 1;
      state.rows.push({ id: id('dddddddd', seq), client_id: id('cccccccc', seq), local_date: day, meal: 'pietus', grams: 100, reference_food_id: null, deleted_at: null, kcal: String(value), protein_g: String(p[i]), name: `Įrašas ${i}` } as never);
    });
  }
  return state;
}

async function startTrends(page: Page, account: Partial<AccountBehaviour>, diaryState = diaryBehaviour()) {
  const state = accountBehaviour(account);
  const calls = await fakeSupabase(page, foodsBehaviour(), diaryState, undefined, state);
  await page.goto('/pokytis');
  await signIn(page);
  await expect(page.getByRole('heading', { name: lt.trends.title, level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: t.title })).toBeVisible();
  return { state, calls, diaryState };
}

async function expectFits(page: Page) {
  const dims = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
  expect(dims.c).toBe(360);
  expect(dims.s).toBeLessThanOrEqual(360);
  expect(await minFontSize(page)).toBeGreaterThanOrEqual(12);
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll<HTMLElement>('[role=button],[role=tab],[role=radio],input').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.getAttribute('aria-label') || el.textContent?.slice(0, 20) || el.tagName}: ${Math.round(r.width)}×${Math.round(r.height)}`);
    });
    return out;
  });
  expect(bad, `small controls:\n${bad.join('\n')}`).toEqual([]);
}

const short = (iso: string) => `${lt.monthsGenitive[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8))}\u00a0d.`;
const { week } = weekOf(TODAY);
const weekDays = range(week.start, 7);
const account = (): Partial<AccountBehaviour> => ({ targets: [{ ...TARGET }], profiles: [{ ...PROFILE }], measurements: flatWeights(addDays(TODAY, -1)) });

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`weekly review in Pokytis, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('a week with a clear problem: ONE trend, ONE problem, ONE action, in the right order, above the suggested goal; nothing is written', async ({ page }) => {
      // kcal on target (2 200), protein 100 g of 150 g
      const { state, calls } = await startTrends(page, account(), diary(weekDays, 2200, 100));
      await expect(page.getByText(t.range(short(week.start), short(week.end)))).toBeVisible();
      await expect(page.getByText(`${w.trend.flat} ${w.vsGoal.slower}`)).toBeVisible();
      await expect(page.getByText(w.problem.protein_low('100', '150'))).toBeVisible();
      await expect(page.getByText(w.action.more_protein('50'))).toBeVisible();
      for (const label of [t.trendLabel, t.problemLabel, t.actionLabel]) await expect(page.getByText(label, { exact: true })).toHaveCount(1);
      // the order on the screen: the weekly review, then the suggested goal, then the weights
      const y = async (name: string) => (await page.getByRole('heading', { name, level: 2 }).boundingBox())!.y;
      expect(await y(t.title)).toBeLessThan(await y(c.title));
      expect(await y(c.title)).toBeLessThan(await page.getByRole('button', { name: lt.trends.logWeight }).evaluate((el) => el.getBoundingClientRect().y));
      await expectFits(page);
      expect(state.writes).toEqual([]);
      expect(calls.filter((x) => !x.startsWith('GET ') && !x.startsWith('OPTIONS ') && !x.includes('/auth/'))).toEqual([]); // reading only
    });

    test('reads only the needed columns, the two weeks, never deleted rows', async ({ page }) => {
      const { diaryState } = await startTrends(page, account(), diary(weekDays, 2200, 100));
      await expect(page.getByText(w.problem.protein_low('100', '150'))).toBeVisible();
      expect(diaryState.rangeSelects.length).toBeGreaterThan(0);
      for (const s of diaryState.rangeSelects) expect(s).toBe('id,local_date,kcal,protein_g');
    });

    test('"Kaip skaičiuota" opens the numbers behind the sentences and closes them again', async ({ page }) => {
      await startTrends(page, account(), diary(weekDays, 2200, 100));
      await expect(page.getByText(t.howIntro)).toHaveCount(0);
      await page.getByRole('button', { name: t.howShow }).click();
      await expect(page.getByRole('button', { name: t.howHide })).toBeVisible();
      await expect(page.getByText(t.howIntro)).toBeVisible();
      await expect(page.getByText(t.days(7, 0, ''))).toBeVisible();
      await expect(page.getByText(t.avgKcal(formatKcal(2200), formatKcal(2200)))).toBeVisible();
      await expect(page.getByText(t.protein(formatGrams(100), 7, formatGrams(150)))).toBeVisible();
      await expect(page.getByText(t.unknown(0, 21))).toBeVisible();
      await expect(page.getByText(t.waterNone)).toBeVisible(); // no water records: not "0 ml"
      await expect(page.getByText(t.previous(0, null))).toBeVisible();
      await expectFits(page);
      await page.getByRole('button', { name: t.howHide }).click();
      await expect(page.getByText(t.howIntro)).toHaveCount(0);
    });

    test('water under 70 % of the target is the problem when nothing before it is', async ({ page }) => {
      const base = account();
      const water: MeasurementRow[] = weekDays.map((day, i) => ({ id: id('99999999', i + 1), kind: 'water', amount: 1000, local_date: day, measured_at: `${day}T09:00:00.000Z`, client_id: id('88888888', i + 1), deleted_at: null }));
      await startTrends(page, { ...base, measurements: [...(base.measurements ?? []), ...water] }, diary(weekDays, 2200, 150));
      await expect(page.getByText(w.problem.water_low('1\u202f000', '2\u202f400'))).toBeVisible();
      await expect(page.getByText(w.action.more_water('1\u202f400'))).toBeVisible();
      await page.getByRole('button', { name: t.howShow }).click();
      await expect(page.getByText(t.water(formatMl(1000), 7, formatMl(2400)))).toBeVisible();
    });

    test('a target changed in the middle of the week: each day is judged by its own target (no false problem) and "Kaip skaičiuota" lists both targets', async ({ page }) => {
      // 2 000 kcal until Tuesday, 2 135 kcal from Wednesday (a confirmed A2 change); eating 2 100 kcal every day
      const base = account();
      const targets = [{ ...TARGET, kcal: 2000 }, { ...TARGET, id: 'cccccccc-0000-4000-8000-000000000002', valid_from: weekDays[2], kcal: 2135 }];
      const { state } = await startTrends(page, { ...base, targets }, diary(weekDays, 2100, 150));
      await expect(page.getByText(w.problem.none)).toBeVisible();
      await expect(page.getByText(w.action.keep_going)).toBeVisible();
      await page.getByRole('button', { name: t.howShow }).click();
      const line = page.getByTestId('week-targets');
      await expect(line).toBeVisible();
      await expect(line).toContainText('Savaitėje galiojo keli tikslai (2)');
      await expect(line).toContainText(`${short(weekDays[0])} – ${short(weekDays[1])}`);
      await expect(line).toContainText(`${short(weekDays[2])} – ${short(weekDays[6])}`);
      await expect(page.getByText(/Vidutinis nuokrypis nuo kiekvienos dienos tikslo: \+4 kcal per dieną\./)).toBeVisible();
      await expectFits(page);
      expect(state.writes).toEqual([]);
    });

    test('too little logged is the problem of the week (a review, not an error)', async ({ page }) => {
      await startTrends(page, account(), diary(weekDays.slice(0, 2), 2200, 150));
      await expect(page.getByText(w.problem.few_data(2, 5))).toBeVisible();
      await expect(page.getByText(w.action.log_more(5))).toBeVisible();
      await expect(page.getByText(t.loadFailed)).toHaveCount(0);
      await expectFits(page);
    });

    test('a new account with nothing yet: the first review comes after the first full week', async ({ page }) => {
      await startTrends(page, { targets: [{ ...TARGET }], profiles: [{ ...PROFILE }] });
      await expect(page.getByText(t.empty)).toBeVisible();
      await expect(page.getByText(t.emptyHint)).toBeVisible();
      await expect(page.getByText(t.problemLabel, { exact: true })).toHaveCount(0);
      await expectFits(page);
    });

    test('no target yet: the review still comes and says what is missing', async ({ page }) => {
      await startTrends(page, { targets: [], profiles: [{ ...PROFILE }], measurements: flatWeights(addDays(TODAY, -1)) }, diary(weekDays, 2200, 100));
      await expect(page.getByText(t.missingTarget)).toBeVisible();
      await expect(page.getByText(t.problemLabel, { exact: true })).toBeVisible();
      // the note has an icon (an svg), not a text sign, and no "ℹ" character
      await expect(page.getByText(t.missingTarget).locator('xpath=..').locator('svg')).toHaveCount(1);
      await expect(page.getByText('ℹ')).toHaveCount(0);
      if (process.env.UI_SHOT_DIR) {
        await page.setViewportSize({ width: 360, height: 800 });
        await page.waitForTimeout(400);
        await page.getByText(t.missingTarget).scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${process.env.UI_SHOT_DIR}/Kortos-savaites-apzvalga-${scheme === 'light' ? 'sviesi' : 'tamsi'}.png` });
      }
    });

    test('no internet: its own message and retry button; the retry shows the review; the weight form stays', async ({ page }) => {
      const state = accountBehaviour(account());
      await fakeSupabase(page, foodsBehaviour(), diary(weekDays, 2200, 100), undefined, state);
      state.failTargets = true;
      await page.goto('/pokytis');
      await signIn(page);
      await expect(page.getByText(t.loadOffline)).toBeVisible();
      await expect(page.getByRole('button', { name: lt.trends.logWeight })).toBeVisible();
      await expect(page.getByRole('button', { name: t.loadRetry })).toBeVisible();
      await expectFits(page);
      state.failTargets = false;
      await page.getByRole('button', { name: t.loadRetry }).click();
      await expect(page.getByText(w.problem.protein_low('100', '150'))).toBeVisible();
      await expect(page.getByText(t.loadOffline)).toHaveCount(0);
    });
  });
}

test.describe('the week turns at Monday 00:00 in Vilnius', () => {
  test.use({ viewport: { width: 360, height: 740 } });
  const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  test('Sunday 23:30 still shows the week before; at 00:30 on Monday the week that has just ended', async ({ page }) => {
    // Sunday 2026-12-27 23:30 in Vilnius (UTC+2), then Monday 2026-12-28 00:30
    const SUNDAY = '2026-12-27T21:30:00Z';
    const MONDAY = '2026-12-27T22:30:00Z';
    const older = range('2026-12-14', 7); // the week before the one that has just ended
    const ended = range('2026-12-21', 7);
    const state = diary(ended, 1700, 150, diary(older, 2200, 150)); // older: on target; the week that ended: far under the target
    await page.clock.setFixedTime(new Date(SUNDAY));
    await startTrends(page, { targets: [{ ...TARGET, valid_from: '2026-10-01' }], profiles: [{ ...PROFILE }], measurements: flatWeights('2026-12-26') }, state);
    await expect(page.getByText(t.range(short('2026-12-14'), short('2026-12-20')))).toBeVisible();
    await expect(page.getByText(w.problem.none)).toBeVisible();

    await page.clock.setFixedTime(new Date(MONDAY));
    await comeBack(page);
    await expect(page.getByText(t.range(short('2026-12-21'), short('2026-12-27')))).toBeVisible();
    await expect(page.getByText(w.problem.kcal_under('1\u202f700', '2\u202f200'))).toBeVisible();
    await expect(page.getByText(w.action.kcal_more('500'))).toBeVisible();
  });
});
