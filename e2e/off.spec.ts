import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, lookupBehaviour, photoBehaviour, signIn, type LookupBehaviour } from './fake-supabase';
import { shot } from './helpers';

// Open Food Facts: a code that is not among the own products is asked from the (made-up) function "barcode-lookup".
// Found -> the product page with the source, then logged by off_food_id; every other answer has its own text and a way to add by hand.
test.use({ baseURL: 'http://localhost:8082' });

const CODE = '5901234123457'; // invented, valid EAN-13
const OFF_ID = 'cccccccc-0000-4000-8000-000000000001';
const offRow = (over: Record<string, unknown> = {}) => ({
  id: OFF_ID, barcode: CODE, name: 'Makaronai Barilla', brand: 'Barilla', serving_g: null, kcal_per100: '359', protein_g_per100: '13', fat_g_per100: '0.1', carbs_g_per100: '70',
  fiber_g_per100: null, sugar_g_per100: '3', sat_fat_g_per100: '0.05', salt_g_per100: '0.25', value_marks: { fat: '<', salt: 'from_sodium' }, license: 'ODbL 1.0',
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

async function start(page: Page, path: string, setup: (diary: DiaryBehaviour, lookup: LookupBehaviour) => void = () => undefined) {
  const diary = diaryBehaviour();
  const lookup = lookupBehaviour();
  setup(diary, lookup);
  await fakeSupabase(page, foodsBehaviour(), diary, photoBehaviour(), undefined, lookup);
  await page.goto(path);
  await signIn(page);
  return { diary, lookup };
}
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });
const scanCode = async (page: Page) => {
  await field(page, lt.scan.manualLabel).fill(CODE);
  await page.getByRole('button', { name: lt.scan.manualButton }).click();
};

async function expectFits(page: Page) {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > 360) out.push('wider than 360');
    document.querySelectorAll<HTMLElement>('[role=button],input').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.height < 43.5) out.push(`${el.getAttribute('aria-label') || el.textContent?.slice(0, 20)}: ${Math.round(r.height)}`);
      if (r.left < -0.5 || r.right > 360.5) out.push('outside window');
    });
    return out;
  });
  expect(bad).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`Open Food Facts, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 }, permissions: [] });

    test('found: the product page shows the source, then it is logged by off_food_id as "Įvertinta" with the way "barcode", and it is in the recent list', async ({ page }) => {
      const { diary, lookup } = await start(page, '/skenuoti?valgis=pietus', (d, l) => {
        const row = offRow();
        d.offFoods.push(row);
        l.reply = { status: 200, body: foundBody(row) };
      });
      await scanCode(page);
      await expect(page.getByText(lt.off.cardTitle)).toBeVisible();
      expect(lookup.requests).toHaveLength(1);
      expect(lookup.requests[0].code).toBe(CODE);
      expect(lookup.requests[0].auth).toMatch(/^Bearer /);
      await expect(page.getByText(lt.off.license)).toBeVisible();
      await expect(page.getByText(lt.off.takenOn('2026-12-10'))).toBeVisible();
      await expect(page.getByText('< 0,1 g')).toBeVisible();
      await expect(page.getByText(lt.off.fromSodium)).toBeVisible();
      await expect(page.getByText(lt.off.estimated)).toBeVisible();
      await expect(page.getByRole('button', { name: new RegExp(lt.off.sourceLink) })).toBeVisible();
      await shot(page, 'off-produktas', scheme);
      await expectFits(page);
      await field(page, lt.live.formGramsLabel).fill('150');
      await page.getByRole('button', { name: lt.live.formSubmit }).click();
      await expect.poll(() => diary.logBodies.length).toBe(1);
      const body = diary.logBodies[0] as { p_method: string; p_meal: string; p_items: Record<string, unknown>[] };
      expect(body).toMatchObject({ p_method: 'barcode', p_meal: 'pietus' });
      expect(body.p_items).toEqual([{ client_id: expect.any(String), off_food_id: OFF_ID, confidence: 'estimated', grams: 150 }]);
      expect(diary.rows[0]).toMatchObject({ off_food_id: OFF_ID, confidence: 'estimated', grams: 150 });
      // the day shows it, with the copied values (150 g of 359 kcal / 100 g = 538.5)
      await expect(page.getByText(/Makaronai Barilla/).first()).toBeVisible();
      // and Įrašyti → "Dažniausi" lists it with the Open Food Facts tag
      await page.goto('/irasyti');
      await expect(page.getByText('Makaronai Barilla').first()).toBeVisible();
      await expect(page.getByText(lt.off.tag).first()).toBeVisible();
    });

    test('a drink: its own text, only the name and the maker go to the form, no numbers; the code is saved with the product', async ({ page }) => {
      const { lookup } = await start(page, '/skenuoti', (_d, l) => {
        l.reply = { status: 200, body: { status: 'needs_label', why: 'liquid', name: 'Gazuotas gėrimas', brand: 'Kola' } };
      });
      await scanCode(page);
      await expect(page.getByText(lt.scan.needsLabelTitle)).toBeVisible();
      await expect(page.getByText(lt.scan.needsLabelLiquid)).toBeVisible();
      await shot(page, 'off-gerimas', scheme);
      await expectFits(page);
      expect(lookup.requests).toHaveLength(1);
      await page.getByRole('button', { name: lt.scan.handButton }).click();
      await expect(field(page, lt.own.name)).toHaveValue('Gazuotas gėrimas');
      await expect(field(page, lt.own.fields.kcal)).toHaveValue('');
      await expect(page.getByText(lt.scan.willSaveCode('5 901234 123457') + ' ' + lt.scan.prefillHint)).toBeVisible();
    });

    for (const [name, reply, title] of [
      ['not found', { status: 200, body: { status: 'not_found' } }, lt.scan.notFoundAllTitle],
      ['no values', { status: 200, body: { status: 'no_values', name: 'Sriuba', brand: null } }, lt.scan.noValuesTitle],
      ['conflict', { status: 200, body: { status: 'conflict', name: 'Sriuba', brand: null } }, lt.scan.conflictTitle],
      ['limit', { status: 429, body: { status: 'rate_limited', scope: 'global', retry_after: 20 } }, lt.scan.limitTitle],
      ['Open Food Facts down', { status: 502, body: { status: 'off_unavailable', reason: 'timeout' } }, lt.scan.offDownTitle],
      ['reply not understood', { status: 502, body: { status: 'bad_reply' } }, lt.scan.badReplyTitle],
      ['not configured', { status: 503, body: { status: 'not_configured' } }, lt.scan.notConfiguredTitle],
    ] as const) {
      test(`${name}: has its own text and adding by hand is always possible`, async ({ page }) => {
        await start(page, '/skenuoti', (_d, l) => { l.reply = reply; });
        await scanCode(page);
        await expect(page.getByText(title)).toBeVisible();
        await expect(page.getByRole('button', { name: lt.scan.handButton })).toBeVisible();
        await expectFits(page);
        if (name === 'limit') await expect(page.getByText(lt.scan.limitHint(20))).toBeVisible();
      });
    }

    test('no connection is not "not found": the code stays, retry works, and the hand way is there', async ({ page }) => {
      const { lookup } = await start(page, '/skenuoti', (_d, l) => { l.reply = 'offline'; });
      await scanCode(page);
      await expect(page.getByText(lt.scan.offlineTitle)).toBeVisible();
      await expect(page.getByText(lt.scan.notFoundAllTitle)).toHaveCount(0);
      await expect(page.getByText('5 901234 123457')).toBeVisible();
      lookup.reply = { status: 200, body: { status: 'not_found' } };
      await page.getByRole('button', { name: lt.scan.retry }).click();
      await expect(page.getByText(lt.scan.notFoundAllTitle)).toBeVisible();
      expect(lookup.requests.length).toBe(2);
      await shot(page, 'off-nera-rysio', scheme);
    });

    test('a product of the person with the same code wins: Open Food Facts is not even asked', async ({ page }) => {
      const { lookup } = await start(page, '/skenuoti', (d) => {
        d.foods.push({ id: 'a0000000-0000-4000-8000-000000000001', user_id: 'u', name: 'Mano makaronai', brand: null, barcode: CODE, verification: 'unverified', value_origin: 'manual', form: null, label_checked_at: null, kcal_per100: '350', protein_g_per100: null, fat_g_per100: null, carbs_g_per100: null, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, extra_nutrients: {}, deleted_at: null });
      });
      await scanCode(page);
      await expect(page.getByText(lt.scan.foundTitle)).toBeVisible();
      expect(lookup.requests).toHaveLength(0);
    });

    test('"Vertės neteisingos": the label way opens with only the name and the code, never Open Food Facts numbers', async ({ page }) => {
      await start(page, `/produktas/${OFF_ID}`, (d) => { d.offFoods.push(offRow()); });
      await expect(page.getByText(lt.off.cardTitle)).toBeVisible();
      await page.getByRole('button', { name: new RegExp(lt.off.wrongButton.slice(0, 20)) }).click();
      await expect(page).toHaveURL(/mano-produktas/);
      expect(page.url()).toContain(`kodas=${CODE}`);
      expect(page.url()).toContain('vardas=');
      expect(page.url()).not.toMatch(/359|kcal/);
    });
  });
}
