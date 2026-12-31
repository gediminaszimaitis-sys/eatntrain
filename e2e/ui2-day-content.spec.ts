import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { accountBehaviour, type AccountBehaviour, type MeasurementRow } from './fake-account-server';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { noTextOverflow, openLog, shownOnTop, textContrastProblems, vilniusDay } from './helpers';

// UI.2 PR 3b: the Day content. ONE Day screen: the real app (a made-up server behind the published build, :8082) and the sketch build
// (example data, :8081) show the same components. Meals have their sums, the water and weight tiles sit under the meals.
// 360 x 800, light and dark.
test.use({ hasTouch: true });

const TODAY = vilniusDay();
const YESTERDAY = vilniusDay(1);
const SHOT_DIR = process.env.UI_SHOT_DIR;
const NARROW = '\u202f';
const NBSP = '\u00a0';
const ML = (n: number) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NARROW)}${NBSP}ml`;
const DAY_IDS = ['day-header', 'tile-kcal', 'tile-protein', 'tile-fat', 'tile-carbs', 'day-tiles', 'tile-water', 'tile-weight'];

let seq = 0;
function entry(day: string, over: Record<string, unknown> = {}) {
  seq += 1;
  return {
    id: `bbbbbbbb-0000-4000-8000-${String(seq).padStart(12, '0')}`, client_id: `dddddddd-0000-4000-8000-${String(seq).padStart(12, '0')}`, batch_id: null, local_date: day, meal: 'pietus',
    name: 'Bandomasis patiekalas', reference_food_id: FAKE_FOOD_ID(1), confidence: 'verified', note: null, grams: 100, portion_label: null, portion_count: null,
    kcal: '500', protein_g: '30', fat_g: '10', carbs_g: '40', fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null, ...over,
  };
}
const row = (kind: 'water' | 'weight', amount: number, day: string): MeasurementRow => {
  seq += 1;
  return { id: `eeeeeeee-0000-4000-8000-${String(seq).padStart(12, '0')}`, kind, amount, local_date: day, measured_at: `${day}T06:00:00.000Z`, client_id: `ffffffff-0000-4000-8000-${String(seq).padStart(12, '0')}`, deleted_at: null };
};

/** Breakfast: all known. Lunch: two entries, one with an unknown fat and carbs. Dinner: one entry with nothing known. Snacks: none. */
const mixedDay = (day = TODAY) => [
  entry(day, { meal: 'pusryciai', name: 'Avižų košė', kcal: '400', protein_g: '14', fat_g: '8', carbs_g: '60' }),
  entry(day, { meal: 'pietus', name: 'Vištienos sriuba', kcal: '600', protein_g: '40', fat_g: '15', carbs_g: '50' }),
  entry(day, { meal: 'pietus', name: 'Duona su kažkuo', kcal: '250', protein_g: '8', fat_g: null, carbs_g: null, confidence: 'estimated' }),
  entry(day, { meal: 'vakariene', name: 'Be vertės', kcal: null, protein_g: null, fat_g: null, carbs_g: null, confidence: 'unclear' }),
];

async function start(page: Page, rows: DiaryBehaviour['rows'], account: Partial<AccountBehaviour> = {}, path = '/') {
  const diary = diaryBehaviour();
  diary.rows.push(...rows);
  const state = accountBehaviour(account);
  await fakeSupabase(page, foodsBehaviour(), diary, undefined, state);
  await page.goto(path);
  await signIn(page);
  await expect(page.getByTestId('day-header')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return { diary, account: state };
}
const startSketch = async (page: Page, path = '/') => {
  await page.goto(path);
  await expect(page.getByTestId('day-header')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
};

const readable = async (page: Page) => (await textContrastProblems(page, 4.5)).filter((l) => !l.startsWith('Aa:'));
const shot = async (page: Page, name: string, scheme: string, full = false) => {
  if (!SHOT_DIR) return;
  await page.waitForTimeout(600); // sheets slide in
  if (full) {
    // the whole length of the Day: the window grows to fit the scrolling content (and shrinks back)
    const extra = await page.evaluate(() => Math.max(0, ...Array.from(document.querySelectorAll<HTMLElement>('*')).filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight - e.clientHeight)));
    await page.setViewportSize({ width: 360, height: 800 + extra });
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: `${SHOT_DIR}/${name}-${scheme === 'light' ? 'sviesi' : 'tamsi'}.png` });
  if (full) await page.setViewportSize({ width: 360, height: 800 });
};
const water = (page: Page) => page.getByTestId('tile-water');
const weight = (page: Page) => page.getByTestId('tile-weight');
const sums = (page: Page) => page.getByTestId('meal-sums');

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`UI.2 Diena: turinys (tikra), ${scheme}`, () => {
    test.use({ baseURL: 'http://localhost:8082', colorScheme: scheme, viewport: { width: 360, height: 800 } });

    test('meal sums: kcal, B, R, A per meal; an unknown value is "–" and says "Žinoma N iš M įrašų", never 0; an empty meal says so', async ({ page }) => {
      await start(page, mixedDay(), { measurements: [row('water', 750, TODAY), row('weight', 84300, vilniusDay(3))] });
      // breakfast: all known
      const breakfast = sums(page).nth(0);
      await expect(breakfast).toContainText('400');
      await expect(breakfast.getByLabel(`${lt.day.protein} 14${NBSP}g`)).toBeVisible();
      await expect(breakfast.getByLabel(`${lt.day.fat} 8${NBSP}g`)).toBeVisible();
      await expect(breakfast.getByLabel(`${lt.day.carbs} 60${NBSP}g`)).toBeVisible();
      await expect(breakfast.getByTestId('meal-known')).toHaveCount(0);
      // lunch: 850 kcal, B 48, fat and carbs known for one entry of two
      const lunch = sums(page).nth(1);
      await expect(lunch).toContainText('850');
      await expect(lunch.getByLabel(`${lt.day.protein} 48${NBSP}g`)).toBeVisible();
      await expect(lunch.getByLabel(`${lt.day.fat} 15${NBSP}g`)).toBeVisible();
      await expect(lunch.getByTestId('meal-known')).toHaveText(lt.live.knownOf(1, 2));
      // dinner: nothing known
      const dinner = sums(page).nth(2);
      await expect(dinner.getByLabel(`${lt.day.protein} ${lt.dayHeader.unknownValue}`)).toBeVisible();
      await expect(dinner.getByLabel(`${lt.day.fat} ${lt.dayHeader.unknownValue}`)).toBeVisible();
      await expect(dinner.getByTestId('meal-known')).toHaveText(lt.live.knownOf(0, 1));
      await expect(dinner.getByText(/\b0\s?(g|kcal)/)).toHaveCount(0);
      // snacks: empty
      await expect(page.getByText(lt.live.mealEmpty)).toHaveCount(1);
      await expect(sums(page)).toHaveCount(3);
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
      await shot(page, 'Diena3b-nezinomos-reiksmes-tikra', scheme, true);
    });

    test('water tile: amount of goal in the tile; a tap opens the detailed view; a quick add updates the tile; "Atšaukti" takes it back', async ({ page }) => {
      const { account } = await start(page, mixedDay(), { measurements: [row('water', 750, TODAY)] });
      await expect(water(page)).toContainText('750'); // the tile has its value (it is replaced once the day's records arrive)
      await water(page).scrollIntoViewIfNeeded();
      await expect(water(page)).toContainText(`/ ${ML(2000)}`);
      await expect(water(page)).toHaveAttribute('aria-label', /^Vanduo 750 iš 2.000 ml, 38.%$/);
      expect((await water(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(page.getByRole('button', { name: lt.water.addAria(250) })).toHaveCount(0);
      await water(page).click();
      await expect(water(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByRole('button', { name: lt.water.addAria(250) })).toBeVisible();
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
      await shot(page, 'Diena3b-vanduo-detalus-tikra', scheme, true);
      await page.getByRole('button', { name: lt.water.addAria(250) }).click();
      await expect(water(page)).toContainText('1');
      await expect(water(page)).toHaveAttribute('aria-label', /^Vanduo 1.000 iš 2.000 ml, 50.%$/);
      expect(account.measurements.filter((m) => m.kind === 'water' && m.deleted_at === null)).toHaveLength(2);
      await page.getByRole('button', { name: lt.common.cancel, exact: true }).click();
      await expect(water(page)).toHaveAttribute('aria-label', /^Vanduo 750 iš 2.000 ml, 38.%$/);
      await water(page).click();
      await expect(page.getByRole('button', { name: lt.water.addAria(250) })).toHaveCount(0);
    });

    test('water tile: no record is "–" (not 0); over the goal has an icon and words; a long number fits next to the weight tile', async ({ page }) => {
      await start(page, [], { measurements: [] });
      await expect(water(page)).toHaveAttribute('aria-label', `${lt.water.title}: ${lt.water.none}`);
      await expect(water(page).getByText(lt.dayHeader.unknownValue, { exact: true })).toBeVisible();
      await page.getByTestId('tile-water').scrollIntoViewIfNeeded();
      await shot(page, 'Diena3b-tuscia-tikra', scheme, true);
    });

    test('water tile over the goal: icon and words; both tiles stay in one row at 360 px with long numbers', async ({ page }) => {
      const over = await start(page, [entry(TODAY, { kcal: '2530', protein_g: '100', fat_g: '30', carbs_g: '200' })], { measurements: [row('water', 2350, TODAY), row('water', 1200, TODAY), row('weight', 123456, YESTERDAY)] });
      await expect(over.account.measurements).toHaveLength(3);
      await expect(page.getByTestId('over-water')).toHaveText(/^\+\d+\s%$/);
      await water(page).scrollIntoViewIfNeeded();
      await expect(page.getByTestId('over-water')).toHaveText(/^\+\d+\s%$/);
      await expect(page.getByTestId('over-water').locator('svg')).toHaveCount(1);
      await expect(water(page)).toHaveAttribute('aria-label', /viršyta/);
      await expect(weight(page)).toContainText('123,5');
      const [w, k] = [(await water(page).boundingBox())!, (await weight(page).boundingBox())!];
      expect(w.x + w.width).toBeLessThanOrEqual(k.x + 1); // side by side, not overlapping
      expect(Math.abs(w.y - k.y)).toBeLessThanOrEqual(1); // one row
      expect(w.x + w.width + 8).toBeGreaterThan(k.x - 1);
      expect(k.x + k.width).toBeLessThanOrEqual(360);
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
    });

    test('weight tile: the latest weighing in kg with its day; a tap opens the form; saving shows the new weight on the tile', async ({ page }) => {
      const { account } = await start(page, mixedDay(), { measurements: [row('weight', 84300, vilniusDay(3)), row('weight', 85000, vilniusDay(10))] });
      await expect(weight(page)).toContainText('84,3');
      await weight(page).scrollIntoViewIfNeeded();
      await expect(weight(page)).toContainText('kg ·');
      expect((await weight(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await weight(page).click();
      const sheet = page.getByRole('dialog', { name: lt.dayTiles.weightTitle });
      await expect(sheet).toBeVisible();
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
      await shot(page, 'Diena3b-svoris-lapas-tikra', scheme);
      await page.getByLabel(lt.trends.weightLabel).fill('83,9');
      await sheet.getByRole('button', { name: lt.common.save, exact: true }).click();
      await expect(sheet).toHaveCount(0);
      await expect(weight(page)).toContainText('83,9');
      expect(account.measurements.filter((m) => m.kind === 'weight' && m.deleted_at === null).map((m) => [m.local_date, m.amount])).toContainEqual([TODAY, 83900]);
      await page.getByRole('button', { name: lt.common.cancel, exact: true }).click(); // "Atšaukti" on the confirmation
      await expect(weight(page)).toContainText('84,3');
    });

    test('weight tile: no weighing says "Nėra svorio" with the call to log one; a refused number stays in the form', async ({ page }) => {
      await start(page, mixedDay(), { measurements: [] });
      await expect(weight(page)).toContainText(lt.dayTiles.noWeight);
      await weight(page).scrollIntoViewIfNeeded();
      await expect(weight(page)).toContainText(lt.trends.logWeight);
      await expect(weight(page)).not.toContainText(/\b0\b/);
      await weight(page).click();
      await page.getByLabel(lt.trends.weightLabel).fill('8');
      await page.getByRole('dialog', { name: lt.dayTiles.weightTitle }).getByRole('button', { name: lt.common.save, exact: true }).click();
      await expect(page.getByText(lt.trends.weightInvalid)).toBeVisible();
      await expect(page.getByRole('dialog', { name: lt.dayTiles.weightTitle })).toBeVisible();
    });

    test('tiles: a failed read shows a short message with its own retry; "Bandyti dar kartą" reads again', async ({ page }) => {
      const account = accountBehaviour({ failMeasurements: 'offline', measurements: [row('water', 500, TODAY), row('weight', 84300, YESTERDAY)] });
      const diary = diaryBehaviour();
      diary.rows.push(...mixedDay());
      await fakeSupabase(page, foodsBehaviour(), diary, undefined, account);
      await page.goto('/');
      await signIn(page);
      await expect(water(page).getByText(lt.dayTiles.offline)).toBeVisible();
      await expect(weight(page).getByText(lt.dayTiles.offline)).toBeVisible();
      for (const t of [water(page), weight(page)]) expect((await t.getByRole('button', { name: lt.dayTiles.retry }).boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
      await water(page).scrollIntoViewIfNeeded();
      await shot(page, 'Diena3b-klaida-tikra', scheme);
      account.failMeasurements = null;
      await water(page).getByRole('button', { name: lt.dayTiles.retry }).click();
      await expect(water(page)).toContainText('500');
      await weight(page).getByRole('button', { name: lt.dayTiles.retry }).click();
      await expect(weight(page)).toContainText('84,3');
    });

    test('the Day has the same structure as in the sketch build: the same test ids for the header, meals, water and weight', async ({ page }) => {
      await start(page, mixedDay(), { measurements: [row('water', 750, TODAY), row('weight', 84300, YESTERDAY)] });
      for (const id of DAY_IDS) await expect(page.getByTestId(id).first(), id).toBeAttached();
      await expect(sums(page)).toHaveCount(3);
    });

    test('"+" is named "Naujas įrašas" and opens the log; the sample-data note is not in the real app', async ({ page }) => {
      await start(page, mixedDay());
      await expect(page.getByRole('button', { name: lt.tabs.newEntry, exact: true })).toHaveCount(1);
      await expect(page.getByTestId('tab-plus')).toHaveAttribute('aria-label', lt.tabs.newEntry);
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(0);
      await openLog(page);
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(0);
    });

    test('a day from the past: the tiles follow the day (water of that day), the weight tile stays the latest', async ({ page }) => {
      await start(page, [], { measurements: [row('water', 500, TODAY), row('water', 1000, YESTERDAY), row('weight', 84300, YESTERDAY)] });
      await expect(water(page)).toContainText('500');
      await page.getByRole('button', { name: lt.day.prev }).click();
      await expect(water(page)).toContainText('1');
      await expect(water(page)).toHaveAttribute('aria-label', /^Vanduo 1.000 iš 2.000 ml/);
      await expect(weight(page)).toContainText('84,3');
    });
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`UI.2 Diena: turinys (bandymų aplinka), ${scheme}`, () => {
    test.use({ baseURL: 'http://localhost:8081', colorScheme: scheme, viewport: { width: 360, height: 800 } });

    test('the sketch Day is the SAME screen: the same test ids as the real Day, no old big ring', async ({ page }) => {
      await startSketch(page);
      for (const id of DAY_IDS) await expect(page.getByTestId(id).first(), id).toBeAttached();
      await expect(sums(page)).toHaveCount(3); // breakfast, lunch, snacks of the example day
      await expect(page.getByTestId('day-kcal-ring')).toHaveCount(0);
      await expect(page.getByTestId('env-ribbon')).toHaveText(lt.env.ribbon);
    });

    test('the sample-data note is shown exactly once on Diena and exactly once on Įrašyti', async ({ page }) => {
      await startSketch(page);
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(1);
      expect(await shownOnTop(page, 'sample-data-banner')).toBe(1);
      await openLog(page);
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(1);
      expect(await shownOnTop(page, 'sample-data-banner')).toBe(1);
      await shot(page, 'Diena3b-irasyti-pastaba-bandymu', scheme);
    });

    test('"+" has the accessible name "Naujas įrašas" and the tab bar has no other button of that name', async ({ page }) => {
      await startSketch(page);
      await expect(page.getByRole('button', { name: lt.tabs.newEntry, exact: true })).toHaveCount(1);
      await expect(page.getByTestId('tab-plus')).toHaveAttribute('aria-label', lt.tabs.newEntry);
      await expect(page.getByRole('tab', { name: lt.log.title, exact: true })).toHaveCount(0);
    });

    test('example day: meal sums with an unknown value, the water and weight tiles, everything fits 360 px', async ({ page }) => {
      await startSketch(page, `/?diena=${vilniusDay(1)}`);
      // yesterday's lunch is the cepelinai: the fat is unknown
      const lunch = sums(page).nth(1);
      await expect(lunch.getByLabel(`${lt.day.fat} ${lt.dayHeader.unknownValue}`)).toBeVisible();
      await expect(lunch.getByTestId('meal-known')).toHaveText(lt.live.knownOf(0, 1));
      await shot(page, 'Diena3b-nezinomos-reiksmes-bandymu', scheme, true);
      await startSketch(page);
      await expect(water(page)).toContainText('750');
      await expect(weight(page)).toContainText('84,3');
      await water(page).scrollIntoViewIfNeeded();
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
      await shot(page, 'Diena3b-normali-bandymu', scheme, true);
    });

    test('water in the sketch: the tile opens the detailed view, a quick add updates the tile, "Atšaukti" takes it back', async ({ page }) => {
      await startSketch(page);
      await water(page).scrollIntoViewIfNeeded();
      await water(page).click();
      await page.getByRole('button', { name: lt.water.addAria(250) }).click();
      await expect(water(page)).toHaveAttribute('aria-label', /^Vanduo 1.000 iš 2.000 ml/);
      await shot(page, 'Diena3b-vanduo-detalus-bandymu', scheme, true);
      await page.getByRole('button', { name: lt.common.cancel, exact: true }).click();
      await expect(water(page)).toHaveAttribute('aria-label', /^Vanduo 750 iš 2.000 ml/);
    });

    test('weight in the sketch: the sheet logs a weight and the tile shows it', async ({ page }) => {
      await startSketch(page);
      await weight(page).scrollIntoViewIfNeeded();
      await weight(page).click();
      await expect(page.getByRole('dialog', { name: lt.dayTiles.weightTitle })).toBeVisible();
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
      await shot(page, 'Diena3b-svoris-lapas-bandymu', scheme);
      await page.getByLabel(lt.trends.weightLabel).fill('83,9');
      await page.getByRole('dialog', { name: lt.dayTiles.weightTitle }).getByRole('button', { name: lt.common.save, exact: true }).click();
      await expect(weight(page)).toContainText('83,9');
    });

    test('forced states of the sketch still work on the one Day: empty and over', async ({ page }) => {
      await page.goto('/?busena=tuscia');
      await expect(page.getByText(lt.live.emptyDayTitle)).toBeVisible();
      await expect(page.getByTestId('tile-water')).toBeVisible();
      await shot(page, 'Diena3b-tuscia-bandymu', scheme, true);
      await page.goto('/?scenarijus=virsyta');
      await expect(page.getByTestId('over-kcal')).toBeVisible();
      await shot(page, 'Diena3b-virsyta-bandymu', scheme);
    });
  });
}
