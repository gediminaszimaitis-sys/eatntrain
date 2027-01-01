import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { accountBehaviour, type AccountBehaviour } from './fake-account-server';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, lookupBehaviour, photoBehaviour, signIn, type LookupBehaviour } from './fake-supabase';
import { noTextOverflow, shot, textContrastProblems, vilniusDay } from './helpers';

// 1.3c PR 3b: an Open Food Facts product with an automatic Lithuanian name shows it as the title, with the mark "Išversta automatiškai"
// and the original; equal / empty / missing = no mark. The profile card counts translations apart from photos.
test.use({ baseURL: 'http://localhost:8082' });

const CODE = '5901234123457';
const id = (n: number) => `cccccccc-0000-4000-8000-${String(n).padStart(12, '0')}`;
const offRow = (over: Record<string, unknown> = {}) => ({
  id: id(1), barcode: CODE, name: 'Whole milk 3.5% fat UHT', name_lt_auto: 'Nenugriebtas UHT pienas, 3,5 % riebumo', brand: 'Farmer', serving_g: null, basis: 'ml', package_ml: 1000, serving_ml: 250, kcal_per100: '64', protein_g_per100: '3.3', fat_g_per100: '3.5',
  carbs_g_per100: '4.8', fiber_g_per100: null, sugar_g_per100: '4.8', sat_fat_g_per100: '2.3', salt_g_per100: '0.1', value_marks: {}, license: 'ODbL 1.0',
  source_url: `https://world.openfoodfacts.org/product/${CODE}`, source_version: 'api 3.6; product 1004', imported_at: '2026-12-10T08:00:00Z', ...over,
});
const foundBody = (row: Record<string, unknown>, withField = true) => ({
  status: 'found', from: 'cache', stale: false, refresh: null,
  food: {
    id: row.id, barcode: row.barcode, name: row.name, ...(withField ? { name_lt_auto: row.name_lt_auto } : {}), brand: row.brand, serving_g: null, basis: row.basis, package_ml: row.package_ml, serving_ml: row.serving_ml,
    per100: { kcal: Number(row.kcal_per100), protein: Number(row.protein_g_per100), fat: Number(row.fat_g_per100), carbs: Number(row.carbs_g_per100), fiber: null, sugar: Number(row.sugar_g_per100), satFat: Number(row.sat_fat_g_per100), salt: Number(row.salt_g_per100) },
    marks: row.value_marks, license: row.license, source_url: row.source_url, source_version: row.source_version, imported_at: row.imported_at,
  },
});

async function start(page: Page, path: string, setup: (diary: DiaryBehaviour, lookup: LookupBehaviour) => void = () => undefined, account?: Partial<AccountBehaviour>) {
  const diary = diaryBehaviour();
  const lookup = lookupBehaviour();
  setup(diary, lookup);
  await fakeSupabase(page, foodsBehaviour(), diary, photoBehaviour(), accountBehaviour(account), lookup);
  await page.goto(path);
  await signIn(page);
  return { diary, lookup };
}
const scanCode = async (page: Page) => {
  await page.getByLabel(lt.scan.manualLabel, { exact: true }).fill(CODE);
  await page.getByRole('button', { name: lt.scan.manualButton }).click();
};
const fits = async (page: Page, ignore: readonly string[] = []) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect(await noTextOverflow(page, ignore)).toEqual([]);
  expect(await textContrastProblems(page)).toEqual([]);
};
const LONG_EN = 'Organic wholegrain oat drink with calcium and vitamins, barista edition';
const LONG_LT = 'Ekologiškas viso grūdo avižų gėrimas su kalciu ir vitaminais, baristų serija';

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`translated product names, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 800 } });

    test('scan: the product page shows the translation as the title, the tag, the original, and the note in the source card', async ({ page }) => {
      await start(page, '/skenuoti', (d, l) => {
        const row = offRow();
        d.offFoods.push(row);
        l.reply = { status: 200, body: foundBody(row) };
      });
      await scanCode(page);
      await expect(page.getByRole('heading', { level: 1, name: /^Nenugriebtas UHT pienas, 3,5 % riebumo, išversta automatiškai, originalas Whole milk 3.5% fat UHT$/ })).toBeVisible();
      await expect(page.getByText(lt.off.translatedTag)).toBeVisible();
      await expect(page.getByText(lt.off.originalLine('Whole milk 3.5% fat UHT'), { exact: true })).toBeVisible();
      await expect(page.getByTestId('off-translated-note')).toContainText('Whole milk 3.5% fat UHT');
      await fits(page);
      await shot(page, 'vertimas-produktas', scheme);
    });

    test('opened by id (read from the table): the same', async ({ page }) => {
      await start(page, `/produktas/${id(1)}`, (d) => { d.offFoods.push(offRow()); });
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nenugriebtas UHT pienas, 3,5 % riebumo');
      await expect(page.getByText(lt.off.translatedTag)).toBeVisible();
      await expect(page.getByText(lt.off.originalLine('Whole milk 3.5% fat UHT'), { exact: true })).toBeVisible();
    });

    for (const [n, over, withField] of [
      ['equal to the name', { name: 'Kefyras 2,5 %', name_lt_auto: 'kefyras 2,5 %' }, true],
      ['empty', { name_lt_auto: null }, true],
      ['the field missing', { name_lt_auto: undefined }, false],
    ] as const) {
      test(`${n}: no mark and no original`, async ({ page }) => {
        const row = offRow(over);
        await start(page, '/skenuoti', (d, l) => {
          d.offFoods.push(row);
          l.reply = { status: 200, body: foundBody(row, withField) };
        });
        await scanCode(page);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(String(row.name));
        await expect(page.getByText(lt.off.cardTitle)).toBeVisible();
        await expect(page.getByText(lt.off.translatedTag)).toHaveCount(0);
        await expect(page.getByText(/Originalas/)).toHaveCount(0);
        await fits(page);
      });
    }

    test('long names do not overflow at 360 px', async ({ page }) => {
      await start(page, `/produktas/${id(2)}`, (d) => { d.offFoods.push(offRow({ id: id(2), name: LONG_EN, name_lt_auto: LONG_LT })); });
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(LONG_LT);
      // the original is one muted line in lists only; on the page it wraps, so nothing is cut
      await fits(page);
    });

    test('Profilis: translations are a line of their own; the photo count and the limit figures do not include them', async ({ page }) => {
      const month = `${vilniusDay().slice(0, 7)}-01`;
      await start(page, '/profilis', undefined, {
        usage: [
          { status: 'done', cost_usd: '0.0100', month_start: month }, { status: 'done', cost_usd: '0.0200', month_start: month, kind: 'photo' },
          { status: 'done', cost_usd: '0.0010', month_start: month, kind: 'translate' }, { status: 'done', cost_usd: '0.0010', month_start: month, kind: 'translate' }, { status: 'done', cost_usd: '0.0010', month_start: month, kind: 'translate' },
        ],
      });
      await expect(page.getByText('Nuotraukų: 2')).toBeVisible();
      await expect(page.getByText('Vertimai: 3')).toBeVisible();
      await expect(page.getByText(lt.aiUsage.translationsHint)).toBeVisible();
      await expect(page.getByText('Kaina: $0,033')).toBeVisible(); // the cost is one shared total
      await fits(page);
      await shot(page, 'vertimas-profilis', scheme);
    });
  });
}
