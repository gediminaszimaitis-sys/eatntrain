import { expect, test, type Page } from '@playwright/test';

import { addDays } from '../src/domain/dates';
import { lt } from '../src/i18n/lt';
import { accountBehaviour, type AccountBehaviour, type MeasurementRow } from './fake-account-server';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { minFontSize, openDayDetails, vilniusDay } from './helpers';

// A2: "Siūlomas naujas tikslas" in Pokytis, with a made-up server behind the published build. Made-up man: 180 cm, born 1990, loses 0.5 % a week.
test.use({ baseURL: 'http://localhost:8082' });

const c = lt.advisor.card;
const TODAY = vilniusDay();
const U = 'aaaaaaaa-0000-4000-8000-000000000001';
const NBSP = '\u00a0';
const NARROW = '\u202f';
const PROFILE = { user_id: U, height_cm: 180, birth_year: 1990, sex: 'male', activity: 'light', goal: 'lose', goal_rate_pct: 0.5 };
const TARGET = { id: 'cccccccc-0000-4000-8000-000000000001', user_id: U, valid_from: addDays(TODAY, -20), kcal: 2000, protein_g: 160, fat_g: 55.6, carbs_g: 200, water_ml: 2400, reason: 'Apskaičiuota', source: 'auto', inputs: { weight_g: 81000 } };

let seq = 0;
const id = (prefix: string, n: number) => `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** The weights: constant 81 kg before the window, then a straight line of the smoothed trend to 80 kg on the last day (the raw values are worked out backwards from the smoothing). */
function weights(): MeasurementRow[] {
  const out: MeasurementRow[] = [];
  const windowStart = addDays(TODAY, -28);
  const add = (day: string, kg: number) => {
    seq += 1;
    out.push({ id: id('eeeeeeee', seq), kind: 'weight', amount: Math.round(kg * 1000), local_date: day, measured_at: `${day}T06:00:00.000Z`, client_id: id('ffffffff', seq), deleted_at: null });
  };
  for (let d = addDays(windowStart, -31); d < windowStart; d = addDays(d, 1)) add(d, 81);
  let prev = 81;
  for (let i = 0; i < 28; i += 1) {
    const t = 81 + ((80 - 81) * (i + 1)) / 28;
    add(addDays(windowStart, i), (t - 0.8 * prev) / 0.2);
    prev = t;
  }
  return out;
}
/** Three entries a day, 2 300 kcal, on the 28 days that end yesterday; `skip` the first days of the window have no entries. */
function diary(skip: number): DiaryBehaviour {
  const state = diaryBehaviour();
  for (let i = skip; i < 28; i += 1) {
    const day = addDays(TODAY, -28 + i);
    [767, 767, 766].forEach((kcal, k) => {
      seq += 1;
      state.rows.push({ id: id('dddddddd', seq), client_id: id('cccccccc', seq), local_date: day, meal: 'pietus', grams: 100, reference_food_id: null, deleted_at: null, kcal: String(kcal), protein_g: null, name: `Įrašas ${k}` } as never);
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
  await expect(page.getByRole('heading', { name: c.title })).toBeVisible();
  return { state, calls, diaryState };
}

async function expectFits(page: Page) {
  const w = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
  expect(w.c).toBe(360);
  expect(w.s).toBeLessThanOrEqual(360);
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

const suggestAccount = (): Partial<AccountBehaviour> => ({ targets: [{ ...TARGET }], profiles: [{ ...PROFILE }], measurements: weights() });

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`weekly recalculation in Pokytis, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('too little data: says what is missing, with numbers, and offers nothing', async ({ page }) => {
      const { state } = await startTrends(page, { targets: [{ ...TARGET }], profiles: [{ ...PROFILE }] });
      await expect(page.getByText(c.insufficientTitle)).toBeVisible();
      await expect(page.getByText('• ' + c.fewDays(0, 0, 20, 10))).toBeVisible();
      await expect(page.getByText('• ' + c.fewWeights(0, 0, 4, 10))).toBeVisible();
      await expect(page.getByRole('button', { name: c.confirm })).toHaveCount(0);
      await expectFits(page);
      expect(state.writes).toEqual([]);
    });

    test('a suggestion: reason with the days that were not counted, the numbers to be saved; nothing is written until "Patvirtinti"; then Diena and Profilis show the new target', async ({ page }) => {
      const { state, diaryState } = await startTrends(page, suggestAccount(), diary(4));
      await expect(page.getByText(c.kcalChange(`2${NARROW}000`, `2${NARROW}135`, '+135'))).toBeVisible();
      await expect(page.getByText(/neįskaičiuota – 4 \(4 – be įrašų\)/)).toBeVisible();
      await expect(page.getByText(c.willSave)).toBeVisible();
      await expect(page.getByText(c.autoNote)).toBeVisible();
      await expect(page.getByText(c.unsaved)).toBeVisible();
      await expectFits(page);
      expect(state.writes).toEqual([]); // reading only
      expect(diaryState.rangeSelects.length).toBeGreaterThan(0);
      for (const s of diaryState.rangeSelects) expect(s).toBe('id,local_date,kcal,protein_g');

      await page.getByRole('button', { name: c.confirm }).click();
      await expect(page.getByText(c.doneTitle)).toBeVisible();
      expect(state.targets).toHaveLength(2);
      const row = state.targets.find((t) => t.valid_from === TODAY)!;
      expect(row).toMatchObject({ kcal: 2135, source: 'auto', water_ml: 2400 });
      expect(row.reason).toMatch(/neįskaičiuota – 4 \(4 – be įrašų\)/);
      expect(row.inputs).toMatchObject({ kind: 'weekly', excluded_days: 4, excluded_no_entries: 4, previous_kcal: 2000, ideal_kcal: 2135 });
      expect(state.targets.find((t) => t.valid_from === TARGET.valid_from)!.kcal).toBe(2000); // earlier days keep theirs
      expect(state.writes).toEqual(['POST']);

      await page.goto('/');
      await openDayDetails(page);
      await expect(page.getByText(lt.goals.eatenOf(`0${NBSP}kcal`, `2${NARROW}135${NBSP}kcal`))).toBeVisible();
      await page.goto('/profilis');
      await expect(page.getByLabel(lt.goals.kcalLabel)).toHaveValue('2135');
    });

    test('"Atmesti" writes nothing, is remembered only on this device, survives a reload and can be shown again', async ({ page }) => {
      const { state, calls } = await startTrends(page, suggestAccount(), diary(4));
      await expect(page.getByRole('button', { name: c.confirm })).toBeVisible();
      const before = calls.length;
      await page.getByRole('button', { name: c.dismiss }).click();
      await expect(page.getByText(c.dismissed)).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem('eat.advisor-dismissed.v1'))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(state.writes).toEqual([]);
      expect(calls.slice(before).filter((x) => !x.startsWith('GET ') && !x.startsWith('OPTIONS '))).toEqual([]); // no write of any kind
      await page.reload();
      await expect(page.getByRole('heading', { name: c.title })).toBeVisible();
      await expect(page.getByText(c.dismissed)).toBeVisible();
      await expect(page.getByRole('button', { name: c.confirm })).toHaveCount(0);
      await page.getByRole('button', { name: c.showAgain }).click();
      await expect(page.getByRole('button', { name: c.confirm })).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem('eat.advisor-dismissed.v1'))).toBeNull();
      expect(state.targets).toHaveLength(1);
    });

    test('no internet when confirming: says so, keeps the suggestion, and the retry makes exactly ONE new row', async ({ page }) => {
      const { state } = await startTrends(page, suggestAccount(), diary(4));
      state.failTargets = true;
      await page.getByRole('button', { name: c.confirm }).click();
      await expect(page.getByText(c.failOffline)).toBeVisible();
      await expect(page.getByText(c.kcalChange(`2${NARROW}000`, `2${NARROW}135`, '+135'))).toBeVisible();
      expect(state.targets).toHaveLength(1);
      state.failTargets = false;
      await page.getByRole('button', { name: c.failRetry }).click();
      await expect(page.getByText(c.doneTitle)).toBeVisible();
      expect(state.targets.filter((t) => t.valid_from === TODAY)).toHaveLength(1);
      expect(state.targets).toHaveLength(2);
      await expectFits(page);
    });

    test('the write arrived but the answer was lost: the retry changes that same row, never a second one', async ({ page }) => {
      const { state } = await startTrends(page, suggestAccount(), diary(4));
      state.loseNextTargetReply = true;
      await page.getByRole('button', { name: c.confirm }).click();
      await expect(page.getByText(c.failOffline)).toBeVisible();
      expect(state.targets.filter((t) => t.valid_from === TODAY)).toHaveLength(1); // the server did get it
      await page.getByRole('button', { name: c.failRetry }).click();
      await expect(page.getByText(c.doneTitle)).toBeVisible();
      expect(state.targets.filter((t) => t.valid_from === TODAY)).toHaveLength(1);
      expect(state.targets).toHaveLength(2);
      expect(state.writes).toEqual(['POST', 'PATCH']);
      expect(state.targets.find((t) => t.valid_from === TODAY)).toMatchObject({ kcal: 2135, source: 'auto' });
    });

    test('a failing read of the data: a message and its own retry button; the weight form stays', async ({ page }) => {
      const state = accountBehaviour({ ...suggestAccount() });
      await fakeSupabase(page, foodsBehaviour(), diary(4), undefined, state);
      state.failTargets = true;
      await page.goto('/pokytis');
      await signIn(page);
      await expect(page.getByText(c.loadOffline)).toBeVisible();
      await expect(page.getByRole('button', { name: lt.trends.logWeight })).toBeVisible();
      state.failTargets = false;
      await page.getByRole('button', { name: c.loadRetry }).click();
      await expect(page.getByRole('button', { name: c.confirm })).toBeVisible();
    });
  });
}
