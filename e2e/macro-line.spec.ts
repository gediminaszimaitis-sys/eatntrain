import { expect, test, type Page } from '@playwright/test';

import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, lookupBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { lt } from '../src/i18n/lt';
import { noTextOverflow, textContrastProblems } from './helpers';

// 1.3c PR 1: the line "kcal + B / R / A" under a product in the list, on the product page and for the chosen amount in the log form.
// The published build with a made-up server, 360 x 800, light and dark.
test.use({ baseURL: 'http://localhost:8082', viewport: { width: 360, height: 800 }, deviceScaleFactor: process.env.UI_SHOT_DIR ? 2 : 1 });

const SHOT_DIR = process.env.UI_SHOT_DIR;
const NBSP = '[\\s\\u00A0\\u202F]';
// the line is written with no-break spaces; the tests read it with any space
const line = (t: string) => new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, NBSP)}$`);

const own = (id: number, name: string, over: Record<string, unknown> = {}) => ({
  id: `a0000000-0000-4000-8000-${String(id).padStart(12, '0')}`, user_id: 'u', name, brand: null, barcode: null, verification: 'unverified', value_origin: 'manual', form: null, label_checked_at: null,
  kcal_per100: '45.0', protein_g_per100: '2.500', fat_g_per100: '1.000', carbs_g_per100: '5.000', fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null,
  extra_nutrients: {}, deleted_at: null, ...over,
});
const DRINK = own(1, 'Ryžių gėrimas', { basis: 'ml', package_ml: 330, kcal_per100: '42.0', protein_g_per100: '0.000', fat_g_per100: null, carbs_g_per100: '10.600' });
const HUGE = own(2, 'Ryžių riebalų mišinys', { kcal_per100: '1234.0', protein_g_per100: '100.500', fat_g_per100: '88.000', carbs_g_per100: '250.000' });

const OFF_ID = 'cccccccc-0000-4000-8000-000000000001';
const CODE = '5901234123457';
const OFF_ROW = {
  id: OFF_ID, barcode: CODE, name: 'Makaronai Barilla', brand: 'Barilla', serving_g: null, kcal_per100: '359', protein_g_per100: '13', fat_g_per100: null, carbs_g_per100: '70',
  fiber_g_per100: null, sugar_g_per100: '3', sat_fat_g_per100: null, salt_g_per100: '0.25', value_marks: { protein: '<', salt: 'from_sodium' }, license: 'ODbL 1.0',
  source_url: `https://world.openfoodfacts.org/product/${CODE}`, source_version: 'api 3.6; product 1004', imported_at: '2026-12-10T08:00:00Z',
};
const OFF_BODY = {
  status: 'found', from: 'off', stale: false, refresh: null,
  food: {
    id: OFF_ID, barcode: CODE, name: OFF_ROW.name, brand: 'Barilla', serving_g: null,
    per100: { kcal: 359, protein: 13, fat: null, carbs: 70, fiber: null, sugar: 3, satFat: null, salt: 0.25 },
    marks: OFF_ROW.value_marks, license: OFF_ROW.license, source_url: OFF_ROW.source_url, source_version: OFF_ROW.source_version, imported_at: OFF_ROW.imported_at,
  },
};

async function start(page: Page, path: string, setup: (d: DiaryBehaviour) => void = () => undefined) {
  const diary = diaryBehaviour();
  diary.foods.push(DRINK, HUGE);
  setup(diary);
  const lookup = lookupBehaviour();
  lookup.reply = { status: 200, body: OFF_BODY };
  await fakeSupabase(page, foodsBehaviour(), diary, photoBehaviour(), undefined, lookup);
  await page.goto(path);
  await signIn(page);
}

async function expectClean(page: Page) {
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(w).toBeLessThanOrEqual(360);
  expect(await noTextOverflow(page)).toEqual([]);
  expect(await textContrastProblems(page, 4.5)).toEqual([]);
}
const snap = async (page: Page, name: string, scheme: string, centre?: string) => {
  if (centre) await page.getByTestId(centre).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/${name}-${scheme}.png`, fullPage: true });
};

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`macro line, ${scheme}`, () => {
    test.use({ colorScheme: scheme });

    test('list: every row has kcal, B, R, A; unknown is "–" never 0; a drink says 100 ml; 4-digit kcal fits', async ({ page }) => {
      await start(page, '/produktai');
      await page.getByLabel(lt.foods.search.label).fill('ry');
      await expect(page.getByText(lt.foods.search.resultCount(4))).toBeVisible();
      await expect(page.getByText(line('100 g: 365 kcal · B 7 · R 0,7 · A 80'))).toBeVisible();
      await expect(page.getByText(line('100 ml: 42 kcal · B 0 · R – · A 10,6'))).toBeVisible();
      await expect(page.getByText(line('100 g: 1 234 kcal · B 100,5 · R 88 · A 250'))).toBeVisible();
      await expectClean(page);
      await snap(page, 'saraso-eilutes', scheme);
      // a USDA row whose carbohydrates are unknown
      await page.getByLabel(lt.foods.search.label).fill('krevetes');
      await expect(page.getByText(line('100 g: 99 kcal · B 24 · R 0,3 · A –'))).toBeVisible();
      await expectClean(page);
    });

    test('product page: the line under the title for a USDA product, then the table; the log form follows the typed grams', async ({ page }) => {
      await start(page, `/produktas/${FAKE_FOOD_ID(4)}`);
      await expect(page.getByTestId('product-macro-line')).toHaveText(line('100 g: 99 kcal · B 24 · R 0,3 · A –'));
      await expect(page.getByText(lt.product.live.per100Title)).toBeVisible();
      const amount = page.getByLabel(lt.live.formGramsLabel);
      await expect(page.getByTestId('amount-macro-line')).toHaveText(line('100 g: 99 kcal · B 24 · R 0,3 · A –'));
      await snap(page, 'produkto-puslapis', scheme);
      await amount.fill('150');
      await expect(page.getByTestId('amount-macro-line')).toHaveText(line('150 g: 149 kcal · B 36 · R 0,4 · A –'));
      await amount.fill('200');
      await expect(page.getByTestId('amount-macro-line')).toHaveText(line('200 g: 198 kcal · B 48 · R 0,6 · A –'));
      await amount.fill('');
      await expect(page.getByTestId('amount-macro-line')).toHaveText(line('100 g: 99 kcal · B 24 · R 0,3 · A –'));
      await amount.fill('150');
      await expectClean(page);
      await snap(page, 'iraso-forma', scheme, 'amount-macro-line');
    });

    test('a drink: the line and the form say ml, never g', async ({ page }) => {
      await start(page, `/produktas/${DRINK.id}`);
      await expect(page.getByTestId('product-macro-line')).toHaveText(line('100 ml: 42 kcal · B 0 · R – · A 10,6'));
      await page.getByLabel(lt.live.formMlLabel).fill('330');
      await expect(page.getByTestId('amount-macro-line')).toHaveText(line('330 ml: 139 kcal · B 0 · R – · A 35'));
      await expect(page.getByTestId('amount-macro-line')).not.toContainText(' g:');
      await expectClean(page);
      await snap(page, 'gerimas', scheme, 'amount-macro-line');
    });

    test('Open Food Facts product: unknown fat is "–", the mark "<" of the table is kept in the line (also for the chosen amount)', async ({ page }) => {
      await start(page, '/skenuoti', (d) => d.offFoods.push(OFF_ROW));
      await page.getByLabel(lt.scan.manualLabel, { exact: true }).fill(CODE);
      await page.getByRole('button', { name: lt.scan.manualButton }).click();
      await expect(page.getByText(lt.off.cardTitle)).toBeVisible();
      await expect(page.getByTestId('product-macro-line')).toHaveText(line('100 g: 359 kcal · B < 13 · R – · A 70'));
      await page.getByLabel(lt.live.formGramsLabel).fill('150');
      await expect(page.getByTestId('amount-macro-line')).toHaveText(line('150 g: 539 kcal · B < 19,5 · R – · A 105'));
      await expectClean(page);
      await snap(page, 'off-produktas', scheme, 'amount-macro-line');
    });
  });
}
