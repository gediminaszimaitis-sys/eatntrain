import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { accountBehaviour, type AccountBehaviour, type MeasurementRow } from './fake-account-server';
import { diaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { minFontSize, shot, vilniusDay, buttonNamed } from './helpers';

// G3: water in one tap on Diena, weight and its trend on Pokytis, with a made-up server behind the published build.
test.use({ baseURL: 'http://localhost:8082' });

const TODAY = vilniusDay();
const NBSP = '\u00a0';
const NARROW = '\u202f';
const ML = (n: number) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NARROW)}${NBSP}ml`;
const KG = (text: string) => `${text}${NBSP}kg`;

let seq = 0;
const row = (kind: 'water' | 'weight', amount: number, day: string, over: Partial<MeasurementRow> = {}): MeasurementRow => {
  seq += 1;
  return { id: `eeeeeeee-0000-4000-8000-${String(seq).padStart(12, '0')}`, kind, amount, local_date: day, measured_at: `${day}T06:00:00.000Z`, client_id: `ffffffff-0000-4000-8000-${String(seq).padStart(12, '0')}`, deleted_at: null, ...over };
};

async function start(page: Page, path: string, ready: () => Promise<void>, account: Partial<AccountBehaviour> = {}) {
  const state = accountBehaviour(account);
  await fakeSupabase(page, foodsBehaviour(), diaryBehaviour(), undefined, state);
  await page.goto(path);
  await signIn(page);
  await ready();
  return state;
}
const startDay = (page: Page, account: Partial<AccountBehaviour> = {}) => start(page, '/', () => expect(page.getByTestId('tile-water')).toBeVisible(), account);
/** The water tile opens the detailed view (the card with the portions and the records) in place. */
const openWater = async (page: Page) => {
  await page.getByTestId('tile-water').click();
  await expect(addWater(page)).toBeVisible();
};
const startTrends = (page: Page, account: Partial<AccountBehaviour> = {}) =>
  start(page, '/pokytis', () => expect(page.getByRole('heading', { name: lt.trends.title, level: 1 })).toBeVisible().then(() => expect(page.getByText(lt.weight.kcalNotReadyTitle)).toBeVisible()), account);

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

const addWater = (page: Page, ml = 250) => page.getByRole('button', { name: lt.water.addAria(ml) });
const undo = (page: Page) => page.getByRole('button', { name: lt.common.cancel, exact: true });

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`water on Diena, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('no water yet says so in words; one tap logs 250 ml for the day and the total grows; "Atšaukti" takes it back', async ({ page }) => {
      const account = await startDay(page);
      await openWater(page);
      await expect(page.getByText(lt.water.none)).toBeVisible();
      await expect(page.getByText(lt.water.targetLine(ML(2000)))).toBeVisible();
      await shot(page, 'vanduo-tuscia', scheme);
      await expectFits(page);
      await addWater(page).click();
      await expect(page.getByText(lt.water.targetOf(ML(250), ML(2000)))).toBeVisible();
      await expect(page.getByText(`${lt.water.added(250)}`)).toBeVisible();
      expect(account.measurements).toEqual([expect.objectContaining({ kind: 'water', amount: 250, local_date: TODAY, deleted_at: null })]);
      await shot(page, 'vanduo-250', scheme);
      await expectFits(page);
      await undo(page).click();
      await expect(page.getByText(lt.water.none)).toBeVisible();
      expect(account.measurements[0].deleted_at).not.toBeNull(); // taken back by deleted_at, not removed for good
    });

    test('the portion can be changed, the choice is remembered on this device, and one tap adds that portion', async ({ page }) => {
      const account = await startDay(page);
      await openWater(page);
      await page.getByRole('radio', { name: /330 ml/ }).click();
      await addWater(page, 330).click();
      await expect(page.getByText(lt.water.targetOf(ML(330), ML(2000)))).toBeVisible();
      expect(account.measurements).toEqual([expect.objectContaining({ amount: 330 })]);
      await page.reload();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      await page.getByTestId('tile-water').click();
      await expect(addWater(page, 330)).toBeVisible(); // 330 is still chosen after a reload
    });

    test('the records of the day: the total is their sum; one can be removed and brought back; the bar says the same in words', async ({ page }) => {
      const account = await startDay(page);
      await openWater(page);
      await addWater(page).click();
      await expect(page.getByText(lt.water.targetOf(ML(250), ML(2000)))).toBeVisible();
      await page.getByRole('radio', { name: /500 ml/ }).click();
      await addWater(page, 500).click();
      await expect(page.getByText(lt.water.targetOf(ML(750), ML(2000)))).toBeVisible();
      await expect(page.getByRole('progressbar', { name: lt.water.title })).toBeVisible();
      await page.getByText(lt.water.records(2)).click();
      await shot(page, 'vanduo-irasai', scheme);
      await expectFits(page);
      await page.getByRole('button', { name: /^Pašalinti vandens įrašą \d/ }).first().click();
      await expect(page.getByText(lt.water.targetOf(ML(250), ML(2000))).or(page.getByText(lt.water.targetOf(ML(500), ML(2000)))).first()).toBeVisible();
      expect(account.measurements.filter((m) => m.deleted_at === null)).toHaveLength(1);
      await undo(page).click();
      await expect(page.getByText(lt.water.targetOf(ML(750), ML(2000)))).toBeVisible();
      expect(account.measurements.filter((m) => m.deleted_at === null)).toHaveLength(2);
    });

    test('no internet: a clear message, nothing is recorded; then "Bandyti dar kartą" makes exactly one record', async ({ page }) => {
      const account = await startDay(page);
      // the day's list must be loaded BEFORE the internet goes
      await openWater(page);
      await expect(page.getByText(lt.water.none)).toBeVisible();
      account.failMeasurements = 'offline';
      await addWater(page).click();
      await expect(page.getByText(lt.water.errOffline)).toBeVisible();
      await expect(page.getByText(lt.water.none)).toBeVisible();
      expect(account.measurements).toHaveLength(0);
      await shot(page, 'vanduo-klaida', scheme);
      await expectFits(page);
      account.failMeasurements = null;
      await page.getByRole('button', { name: lt.water.retry }).click();
      await expect(page.getByText(lt.water.targetOf(ML(250), ML(2000)))).toBeVisible();
      await expect(page.getByText(lt.water.errOffline)).toHaveCount(0);
      expect(account.measurements).toHaveLength(1);
    });

    test('the list fails: the tile says so and has its own retry; a failed write later has another retry; each does only its own job', async ({ page }) => {
      const account = accountBehaviour({ failMeasurements: 'offline' });
      await fakeSupabase(page, foodsBehaviour(), diaryBehaviour(), undefined, account);
      await page.goto('/');
      await signIn(page);
      const tile = page.getByTestId('tile-water');
      await expect(tile.getByText(lt.dayTiles.offline)).toBeVisible(); // the day's list could not be shown
      await expect(tile.getByRole('button', { name: lt.dayTiles.retry })).toBeVisible();
      await expect(addWater(page)).toHaveCount(0); // no detailed view without the day's records
      await shot(page, 'vanduo-klaida-sarasas', scheme);
      await expectFits(page);
      account.failMeasurements = null;
      await tile.getByRole('button', { name: lt.dayTiles.retry }).click(); // only shows the list: nothing is written
      await expect(tile.getByText(lt.dayTiles.offline)).toHaveCount(0);
      expect(account.measurements).toHaveLength(0);
      await openWater(page);
      account.failMeasurements = 'offline';
      await addWater(page).click();
      await expect(page.getByText(lt.water.errOffline)).toBeVisible(); // the write failed
      account.failMeasurements = null;
      await page.getByRole('button', { name: lt.water.retry }).click(); // only writes: exactly one record
      await expect(page.getByText(lt.water.targetOf(ML(250), ML(2000)))).toBeVisible();
      expect(account.measurements).toHaveLength(1);
    });

    test('another day gets its own water, written for that day', async ({ page }) => {
      const account = await startDay(page, { measurements: [row('water', 500, TODAY)] });
      await openWater(page);
      await expect(page.getByText(lt.water.targetOf(ML(500), ML(2000)))).toBeVisible();
      await page.getByRole('button', { name: lt.day.prev }).click();
      await expect(addWater(page)).toHaveCount(0); // another day: the detailed view is closed again
      await openWater(page);
      await expect(page.getByText(lt.water.none)).toBeVisible(); // yesterday has none: today's 500 ml is not counted
      await addWater(page).click();
      await expect(page.getByText(lt.water.targetOf(ML(250), ML(2000)))).toBeVisible();
      expect(account.measurements.map((m) => [m.local_date, m.amount])).toEqual([[TODAY, 500], [vilniusDay(1), 250]]);
    });

    test('a day without a goal shows only the total, no bar and no "0 of 0"', async ({ page }) => {
      await startDay(page, { targets: [], measurements: [row('water', 250, TODAY)] });
      await expect(page.getByTestId('tile-water').getByText('/', { exact: false })).toHaveCount(0); // the tile: the amount only
      await openWater(page);
      await expect(page.getByText(lt.water.totalOnly(ML(250)))).toBeVisible();
      await expect(page.getByText(lt.water.noTarget)).toBeVisible();
      await expect(page.getByRole('progressbar', { name: lt.water.title })).toHaveCount(0);
    });
  });

  test.describe(`weight and trend on Pokytis, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('no weighing yet: an empty state with a hint, no sample-data banner, and the calories chart is honestly not there', async ({ page }) => {
      await startTrends(page);
      await expect(page.getByText(lt.weight.noWeightsTitle)).toBeVisible();
      await expect(page.getByText(lt.weight.noWeightsHint)).toBeVisible();
      await expect(page.getByText(lt.weight.kcalNotReady)).toBeVisible();
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(0);
      await shot(page, 'svoris-tuscia', scheme);
      await expectFits(page);
    });

    test('a weighing: wrong values are refused; a right one is saved in grams for today; too few for a trend says so; "Atšaukti" takes it back', async ({ page }) => {
      const account = await startTrends(page);
      await page.getByRole('button', { name: lt.trends.logWeight }).click();
      for (const bad of ['5', 'abc', '401']) {
        await page.getByLabel(lt.trends.weightLabel).fill(bad);
        await buttonNamed(page, lt.common.save, true).click();
        await expect(page.getByText(`${lt.trends.weightInvalid}`)).toBeVisible();
      }
      expect(account.measurements).toHaveLength(0);
      await shot(page, 'svoris-forma', scheme);
      await expectFits(page);
      await page.getByLabel(lt.trends.weightLabel).fill('84,3');
      await buttonNamed(page, lt.common.save, true).click();
      await expect(page.getByText(lt.weight.notEnough).first()).toBeVisible();
      await expect(page.getByText(`${lt.weight.saved(KG('84,3'), '')}`.replace(/ \(\)$/, ''), { exact: false })).toBeVisible();
      expect(account.measurements).toEqual([expect.objectContaining({ kind: 'weight', amount: 84300, local_date: TODAY })]);
      await undo(page).click();
      await expect(page.getByText(lt.weight.noWeightsTitle)).toBeVisible();
      expect(account.measurements[0].deleted_at).not.toBeNull();
    });

    test('enough weighings: the chart, the trend now, its change and the explanation; records can be removed and brought back', async ({ page }) => {
      const measurements = [row('weight', 82000, vilniusDay(14)), row('weight', 81600, vilniusDay(10)), row('weight', 81200, vilniusDay(6)), row('weight', 80900, vilniusDay(3)), row('weight', 80500, TODAY)];
      const account = await startTrends(page, { measurements });
      await expect(page.getByLabel(new RegExp(lt.trends.chartWeightAria))).toBeVisible();
      await expect(page.getByText(lt.weight.current, { exact: true })).toBeVisible();
      await expect(page.getByText(lt.weight.changeOver(30), { exact: true })).toBeVisible();
      await expect(page.getByText(lt.weight.smoothed)).toBeVisible();
      await expect(page.getByText(lt.weight.notEnough)).toHaveCount(0);
      await page.getByText(lt.weight.recordsTitle(5)).click();
      await shot(page, 'svoris-tendencija', scheme);
      await expectFits(page);
      await page.getByRole('button', { name: /^Pašalinti svėrimą .*80,5/ }).click();
      await expect(page.getByText(`${lt.weight.removed(KG('80,5'))}`)).toBeVisible();
      expect(account.measurements.filter((m) => m.deleted_at === null)).toHaveLength(4);
      await undo(page).click();
      await expect(page.getByText(lt.weight.recordsTitle(5))).toBeVisible();
      expect(account.measurements.filter((m) => m.deleted_at === null)).toHaveLength(5);
    });

    test('two weighings are not enough for a trend: it says so with the count; the range chips change the window', async ({ page }) => {
      await startTrends(page, { measurements: [row('weight', 82000, vilniusDay(20)), row('weight', 81000, vilniusDay(2)), row('weight', 80500, TODAY)] });
      await expect(page.getByText(lt.weight.notEnoughCount(3, 30).replace(/\d+ d\./, '30 d.'), { exact: false }).or(page.getByLabel(new RegExp(lt.trends.chartWeightAria))).first()).toBeVisible();
      await page.getByRole('radio', { name: new RegExp(lt.trends.range7) }).click();
      await expect(page.getByText(lt.weight.notEnough)).toBeVisible();
      await expect(page.getByText(lt.weight.notEnoughCount(2, 7))).toBeVisible();
      await expect(page.getByLabel(new RegExp(lt.trends.chartWeightAria))).toHaveCount(0);
    });

    test('a past day can be chosen; a later one cannot; the weighing is written for that day', async ({ page }) => {
      const account = await startTrends(page);
      await page.getByRole('button', { name: lt.trends.logWeight }).click();
      await expect(page.getByRole('button', { name: lt.weight.nextDay })).toBeDisabled();
      await page.getByRole('button', { name: lt.weight.prevDay }).click();
      await page.getByRole('button', { name: lt.weight.prevDay }).click();
      await page.getByLabel(lt.trends.weightLabel).fill('80');
      await buttonNamed(page, lt.common.save, true).click();
      await expect(page.getByText(lt.weight.notEnough).first()).toBeVisible();
      expect(account.measurements).toEqual([expect.objectContaining({ amount: 80000, local_date: vilniusDay(2) })]);
    });

    test('no internet: a clear message, the typed weight stays, and "Bandyti dar kartą" makes exactly one record', async ({ page }) => {
      const account = await startTrends(page);
      await expect(page.getByText(lt.weight.noWeightsTitle)).toBeVisible(); // the list is loaded BEFORE the internet goes
      await page.getByRole('button', { name: lt.trends.logWeight }).click();
      await page.getByLabel(lt.trends.weightLabel).fill('84,3');
      account.failMeasurements = 'offline';
      await buttonNamed(page, lt.common.save, true).click();
      await expect(page.getByText(lt.weight.errOffline)).toBeVisible();
      await expect(page.getByLabel(lt.trends.weightLabel)).toHaveValue('84,3');
      expect(account.measurements).toHaveLength(0);
      await shot(page, 'svoris-klaida', scheme);
      await expectFits(page);
      account.failMeasurements = null;
      await page.getByRole('button', { name: lt.weight.retry }).click();
      await expect(page.getByText(lt.weight.notEnough).first()).toBeVisible();
      expect(account.measurements).toHaveLength(1);
    });

    test('a failing read shows an error with "Bandyti dar kartą"', async ({ page }) => {
      const account = accountBehaviour({ failMeasurements: 'offline' });
      await fakeSupabase(page, foodsBehaviour(), diaryBehaviour(), undefined, account);
      await page.goto('/pokytis');
      await signIn(page);
      await expect(page.getByText(lt.weight.loadOffline)).toBeVisible();
      account.failMeasurements = null;
      await page.getByRole('button', { name: lt.weight.loadRetry }).click();
      await expect(page.getByText(lt.weight.noWeightsTitle)).toBeVisible();
    });
  });
}
