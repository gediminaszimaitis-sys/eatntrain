import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { accountBehaviour, type MeasurementRow } from './fake-account-server';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { KNOWN_ISSUES, noTextOverflow, openDayDetails, textContrastProblems, vilniusDay } from './helpers';

// UI.1 PR 2a: the new components on the real screens, WITH DATA, at 360 px in the light and the dark theme: text never leaves its box.
// The data is made up: a ~60 character product name, 12 345 kcal, 1 234 g, 9 entries in one day, "Neaišku" tags, an exceeded goal.
test.use({ baseURL: 'http://localhost:8082' });

const TODAY = vilniusDay();
const LONG = 'Itin ilgas ekologiškas pilno grūdo avižinių dribsnių batonėlis su riešutais';
const SHOTS = process.env.UI_SHOT_DIR;

let n = 0;
function entry(day: string, meal: string, name: string, kcal: number, over: Record<string, unknown> = {}) {
  n += 1;
  return {
    id: `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, '0')}`, client_id: `dddddddd-0000-4000-8000-${String(n).padStart(12, '0')}`, batch_id: null, local_date: day, meal,
    name, reference_food_id: FAKE_FOOD_ID(1), confidence: 'verified', note: null, grams: 100, basis: 'g', ml: null, portion_label: null, portion_count: null, method: 'manual',
    kcal: String(kcal), protein_g: '12', fat_g: '8', carbs_g: '30', fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null, ...over,
  };
}

/** 9 entries that add up to 2 135 kcal (2 000 is the goal: exceeded by 135 kcal, 7 %). */
const dayRows = (extra: ReturnType<typeof entry>[] = []) => [
  entry(TODAY, 'pusryciai', 'Avižų dribsniai su pienu', 300),
  entry(TODAY, 'pusryciai', LONG, 250, { confidence: 'unclear', grams: 1234 }),
  entry(TODAY, 'pusryciai', 'Kava su pienu', 400, { confidence: 'estimated' }),
  entry(TODAY, 'pietus', 'Vištienos sriuba', 180),
  entry(TODAY, 'pietus', 'Makaronai su mėsos padažu', 220, { confidence: 'unclear' }),
  entry(TODAY, 'pietus', 'Obuolys', 150),
  entry(TODAY, 'vakariene', 'Žuvis su daržovėmis', 340),
  entry(TODAY, 'vakariene', 'Jogurtas', 120, { confidence: 'estimated' }),
  entry(TODAY, 'uzkandziai', 'Riešutai', 175),
  ...extra,
];

let w = 0;
const weight = (amount: number, daysAgo: number): MeasurementRow => {
  w += 1;
  const day = vilniusDay(daysAgo);
  return { id: `eeeeeeee-0000-4000-8000-${String(w).padStart(12, '0')}`, kind: 'weight', amount, local_date: day, measured_at: `${day}T06:00:00.000Z`, client_id: `ffffffff-0000-4000-8000-${String(w).padStart(12, '0')}`, deleted_at: null };
};

async function start(page: Page, path: string, rows: DiaryBehaviour['rows']) {
  const diary = diaryBehaviour();
  diary.rows.push(...(rows as never[]));
  diary.foods.push(
    ...[LONG, 'Mano jogurtas', 'Mano duona'].map((name, i) => ({
      id: `a0000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, user_id: 'u', name, brand: null, barcode: null, verification: 'unverified', value_origin: 'manual', form: null, label_checked_at: null,
      kcal_per100: '45.0', protein_g_per100: '2.500', fat_g_per100: null, carbs_g_per100: null, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, extra_nutrients: {}, deleted_at: null,
    })),
  );
  const account = accountBehaviour({
    targets: [{ id: 'cccccccc-0000-4000-8000-000000000001', user_id: 'aaaaaaaa-0000-4000-8000-000000000001', valid_from: '2026-01-01', kcal: 2000, protein_g: 150, fat_g: 75, carbs_g: 250, water_ml: 2000, reason: 'Pradinis tikslas' }],
    measurements: [weight(82000, 14), weight(81600, 10), weight(81200, 6), weight(80900, 3), weight(80500, 0)],
  });
  await fakeSupabase(page, foodsBehaviour(), diary, undefined, account);
  await page.goto(path);
  await signIn(page);
}

async function shot(page: Page, name: string, scheme: string) {
  if (!SHOTS) return;
  await page.setViewportSize({ width: 360, height: 740 });
  const extra = await page.evaluate(() => {
    let max = 0;
    document.querySelectorAll<HTMLElement>('*').forEach((el) => {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) max = Math.max(max, el.scrollHeight - el.clientHeight);
    });
    return max;
  });
  if (extra > 0) await page.setViewportSize({ width: 360, height: 740 + extra + 8 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}/${name}-${scheme}.png` });
  await page.setViewportSize({ width: 360, height: 740 });
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`UI.1 2a with data, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    async function expectNoOverflow(page: Page, screen: string) {
      await page.evaluate(() => document.fonts.ready);
      const problems = await noTextOverflow(page, KNOWN_ISSUES[screen] ?? []);
      expect(problems, `text does not fit on ${screen} (${scheme}):\n${problems.join('\n')}`).toEqual([]);
      const unreadable = await textContrastProblems(page);
      expect(unreadable, `text is hard to read on ${screen} (${scheme}):\n${unreadable.join('\n')}`).toEqual([]);
    }

    test('Diena: 9 entries, a ~60 character name, "Neaišku" tags, an exceeded goal (2 135 of 2 000): the ring, the macro bars, every text fits', async ({ page }) => {
      await start(page, '/', dayRows());
      await expect(page.getByText(LONG).first()).toBeVisible();
      await expect(page.getByLabel(`${lt.live.editEntry}: ${LONG}`)).toBeVisible();
      await expectNoOverflow(page, 'diena');
      await shot(page, 'diena-virsyta', scheme);
      // the big ring (now in "Detalės") says it in words with an icon, and the long name keeps its full accessible name
      await openDayDetails(page);
      await expect(page.getByRole('progressbar', { name: /2.?135 iš 2.?000 kcal, viršyta 135 kcal, 7 procentai/ })).toBeVisible();
      await expect(page.getByTestId('ring-line').locator('svg')).toHaveCount(1);
      await expect(page.getByRole('progressbar', { name: new RegExp(`^${lt.day.protein} `) })).toBeVisible();
      await expect(page.getByText(lt.status.unclear).first()).toBeVisible();
      await expectNoOverflow(page, 'diena');
    });

    test('Diena: 12 345 kcal and 1 234 g: big numbers fit, the whole ring is in the over colour', async ({ page }) => {
      await start(page, '/', dayRows([entry(TODAY, 'pietus', 'Didelė porcija', 10210, { grams: 1234, protein_g: '1234', fat_g: '500', carbs_g: '900' })]));
      await expectNoOverflow(page, 'diena'); // the compact header with a 5-digit number
      await openDayDetails(page);
      await expect(page.getByRole('progressbar', { name: /12.?345 iš 2.?000 kcal, viršyta 10.?345 kcal/ })).toBeVisible();
      await page.waitForTimeout(700);
      await expectNoOverflow(page, 'diena');
      await shot(page, 'diena-12345', scheme);
    });

    test('Įrašyti: long names in "Dažni" and "Neseniai"', async ({ page }) => {
      const rows = dayRows();
      await start(page, '/irasyti', [...rows.filter((r) => r.name !== LONG), ...rows.filter((r) => r.name === LONG)]);
      await expect(page.getByRole('heading', { name: lt.log.title, level: 1 })).toBeVisible();
      await page.waitForTimeout(800);
      await shot(page, 'irasyti', scheme);
      await expect(page.getByText(LONG).first()).toBeVisible();
      await expectNoOverflow(page, 'irasyti');
    });

    test('Produktai: own products with a ~60 character name', async ({ page }) => {
      await start(page, '/produktai', dayRows());
      await expect(page.getByRole('heading', { name: lt.foods.title, level: 1 })).toBeVisible();
      await expect(page.getByText(LONG).first()).toBeVisible();
      await expectNoOverflow(page, 'produktai');
      await shot(page, 'produktai', scheme);
    });

    test('Pokytis: weighings and the chart', async ({ page }) => {
      await start(page, '/pokytis', dayRows());
      await expect(page.getByRole('heading', { name: lt.trends.title, level: 1 })).toBeVisible();
      await expectNoOverflow(page, 'pokytis');
      await shot(page, 'pokytis', scheme);
    });

    test('Profilis', async ({ page }) => {
      await start(page, '/profilis', dayRows());
      await expect(page.getByRole('heading', { name: lt.profile.title, level: 1 })).toBeVisible();
      await expectNoOverflow(page, 'profilis');
      await shot(page, 'profilis', scheme);
    });
  });
}

// the sketch build (fictional data): Diena and the design preview
test.describe('sketch build', () => {
  test.use({ baseURL: 'http://localhost:8081', viewport: { width: 360, height: 740 } });
  for (const scheme of ['light', 'dark'] as const) {
    test(`/dizainas fits, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/dizainas');
      await expect(page.getByRole('heading', { name: lt.design.title, level: 1 })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const problems = await noTextOverflow(page, []);
      expect(problems, problems.join('\n')).toEqual([]);
    });
    test(`Diena of the sketch build fits, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/');
      await expect(page.getByTestId('day-kcal-ring')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const problems = await noTextOverflow(page, KNOWN_ISSUES.diena ?? []);
      expect(problems, problems.join('\n')).toEqual([]);
    });
  }
});
