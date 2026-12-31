import { expect, test, type Page } from '@playwright/test';

import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOODS, FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, lookupBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { lt } from '../src/i18n/lt';
import { noTextOverflow, textContrastProblems } from './helpers';

// Warnings for numbers that cannot all be true, for a product of ANY source (reference, own, Open Food Facts): the same card on
// the product page. It only informs. The published build with a made-up server, 360 x 800, light and dark.
test.use({ baseURL: 'http://localhost:8082', viewport: { width: 360, height: 800 }, deviceScaleFactor: process.env.UI_SHOT_DIR ? 2 : 1 });

const SHOT_DIR = process.env.UI_SHOT_DIR;
const CODE = '5901234123457';
const OFF_ID = 'cccccccc-0000-4000-8000-000000000001';

// made-up reference rows with impossible numbers, as if a source sent them (the sample data itself is kept possible by a test)
const BAD_REF = FAKE_FOOD_ID(81);
FAKE_FOODS.push({ ...FAKE_FOODS[0], id: BAD_REF, name: 'Bandomasis įspėjimas (sotieji)', kcal_per100: '30.0', protein_g_per100: '2.000', fat_g_per100: '0.300', carbs_g_per100: '4.000', sugar_g_per100: '1.000', sat_fat_g_per100: '2.000', fiber_g_per100: null });
const FINE_REF = FAKE_FOOD_ID(8); // cooked rice

const own = (id: number, name: string, over: Record<string, unknown> = {}) => ({
  id: `a0000000-0000-4000-8000-${String(id).padStart(12, '0')}`, user_id: 'u', name, brand: null, barcode: null, verification: 'unverified', value_origin: 'manual', form: null, label_checked_at: null,
  kcal_per100: '45.0', protein_g_per100: '2.500', fat_g_per100: '1.000', carbs_g_per100: '5.000', fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null,
  extra_nutrients: {}, deleted_at: null, ...over,
});
const OWN_BAD = own(1, 'Mano bandomasis (B+R+A)', { kcal_per100: '900.0', protein_g_per100: '50.000', fat_g_per100: '40.000', carbs_g_per100: '40.000' });

const offRow = (over: Record<string, unknown> = {}) => ({
  id: OFF_ID, barcode: CODE, name: 'Bandomasis OFF', brand: 'Barilla', serving_g: null, kcal_per100: '359', protein_g_per100: '13', fat_g_per100: '1', carbs_g_per100: '70',
  fiber_g_per100: null, sugar_g_per100: '3', sat_fat_g_per100: '0.2', salt_g_per100: '0.25', value_marks: {}, license: 'ODbL 1.0',
  source_url: `https://world.openfoodfacts.org/product/${CODE}`, source_version: 'api 3.6; product 1004', imported_at: '2026-12-10T08:00:00Z', ...over,
});
const foundBody = (row: Record<string, unknown>) => ({
  status: 'found', from: 'off', stale: false, refresh: null,
  food: {
    id: row.id, barcode: row.barcode, name: row.name, brand: row.brand, serving_g: null,
    per100: { kcal: Number(row.kcal_per100), protein: Number(row.protein_g_per100), fat: Number(row.fat_g_per100), carbs: Number(row.carbs_g_per100), fiber: null, sugar: Number(row.sugar_g_per100), satFat: Number(row.sat_fat_g_per100), salt: Number(row.salt_g_per100) },
    marks: row.value_marks, license: row.license, source_url: row.source_url, source_version: row.source_version, imported_at: row.imported_at,
  },
});

async function start(page: Page, path: string, setup: (d: DiaryBehaviour, l: ReturnType<typeof lookupBehaviour>) => void = () => undefined) {
  const diary = diaryBehaviour();
  const lookup = lookupBehaviour();
  setup(diary, lookup);
  await fakeSupabase(page, foodsBehaviour(), diary, photoBehaviour(), undefined, lookup);
  await page.goto(path);
  await signIn(page);
  return { diary, lookup };
}
async function scan(page: Page, row: Record<string, unknown>) {
  await start(page, '/skenuoti', (d, l) => { d.offFoods.push(row); l.reply = { status: 200, body: foundBody(row) }; });
  await page.getByLabel(lt.scan.manualLabel, { exact: true }).fill(CODE);
  await page.getByRole('button', { name: lt.scan.manualButton }).click();
  await expect(page.getByText(lt.off.cardTitle)).toBeVisible();
}
async function expectClean(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect(await noTextOverflow(page)).toEqual([]);
  expect(await textContrastProblems(page, 4.5)).toEqual([]);
}
const snap = async (page: Page, name: string, scheme: string) => {
  if (!SHOT_DIR) return;
  await page.getByTestId('plausibility-warning').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: `${SHOT_DIR}/${name}-${scheme}.png` });
};
const warning = (page: Page) => page.getByTestId('plausibility-warning');

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`implausible numbers, ${scheme}`, () => {
    test.use({ colorScheme: scheme });

    test('reference product with saturates over fat: the warning is shown, the numbers are not changed, logging is not blocked', async ({ page }) => {
      await start(page, `/produktas/${BAD_REF}`);
      await expect(warning(page)).toBeVisible();
      await expect(warning(page)).toHaveText(lt.own.warn.title);
      await expect(page.getByText(lt.own.warn.sat)).toBeVisible();
      await expect(page.getByText(lt.product.warnHint)).toBeVisible();
      await expect(page.getByText('2 g', { exact: true }).first()).toBeVisible(); // the number from the source stays as it came
      await expect(page.getByLabel(lt.live.formGramsLabel)).toBeEnabled();
      await expectClean(page);
      await snap(page, 'produktas-sotieji', scheme);
    });

    test('own product with protein + fat + carbohydrate over 100: the warning names the sum', async ({ page }) => {
      await start(page, `/produktas/${OWN_BAD.id}`, (d) => d.foods.push(OWN_BAD));
      await expect(warning(page)).toBeVisible();
      await expect(page.getByText(lt.own.warn.macros('130', 'g'))).toBeVisible();
      await expectClean(page);
      await snap(page, 'mano-produktas-suma', scheme);
    });

    test('Open Food Facts product with saturates over fat and a sum over 100: one card with both lines, the source card stays', async ({ page }) => {
      await scan(page, offRow({ kcal_per100: '900', protein_g_per100: '50', fat_g_per100: '40', carbs_g_per100: '40', sat_fat_g_per100: '45', sugar_g_per100: '3' }));
      await expect(warning(page)).toHaveCount(1);
      await expect(page.getByText(lt.own.warn.sat)).toHaveCount(1);
      await expect(page.getByText(lt.own.warn.macros('130', 'g'))).toBeVisible();
      await expect(page.getByText(lt.off.license)).toBeVisible();
      await expectClean(page);
      await snap(page, 'off-suma-sotieji', scheme);
    });

    test('a normal reference product and a normal Open Food Facts product show no warning', async ({ page }) => {
      await start(page, `/produktas/${FINE_REF}`);
      await expect(page.getByRole('heading', { name: 'Ryžiai, virti', level: 1 })).toBeVisible();
      await expect(warning(page)).toHaveCount(0);
      await expectClean(page);
    });

    test('a normal Open Food Facts product shows no warning', async ({ page }) => {
      await scan(page, offRow());
      await expect(warning(page)).toHaveCount(0);
      await expectClean(page);
    });
  });
}
