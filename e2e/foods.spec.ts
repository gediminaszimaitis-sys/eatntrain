import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { expectTabLabelsNotClipped, minFontSize, shot } from './helpers';

// The published build (real app behind a login) with a made-up server that answers the product requests.
test.use({ baseURL: 'http://localhost:8082' });

const s = lt.foods.search;

async function openFoods(page: Page, behaviour = foodsBehaviour()) {
  await fakeSupabase(page, behaviour);
  await page.goto('/produktai');
  await signIn(page);
  await expect(page.getByRole('heading', { name: lt.foods.title, level: 1 })).toBeVisible();
  return behaviour;
}
const box = (page: Page) => page.getByLabel(s.label);

async function expectFits(page: Page) {
  const w = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
  expect(w.c).toBe(360);
  expect(w.s).toBeLessThanOrEqual(360);
  expect(await minFontSize(page)).toBeGreaterThanOrEqual(12);
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll<HTMLElement>('[role=button],[role=radio],[role=link],input').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.textContent?.slice(0, 20) || el.tagName}: ${Math.round(r.width)}×${Math.round(r.height)}`);
      if (r.left < -0.5 || r.right > 360.5) out.push('outside window');
    });
    return out;
  });
  expect(bad, `small controls:\n${bad.join('\n')}`).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme });

    test('starting view: useful, no sample-data banner, no fake "new product" button; other screens keep the banner', async ({ page }) => {
      await openFoods(page);
      await expect(page.getByText(s.startTitle)).toBeVisible();
      await expect(page.getByRole('radio', { name: 'Kiaušinis' })).toBeVisible();
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(0);
      await expect(page.getByText(lt.foods.newFood)).toHaveCount(0);
      await expectFits(page);
      await expectTabLabelsNotClipped(page);
      await shot(page, 'produktai-live-pradzia', scheme);
      // Diena, Įrašyti and Pokytis use real data now (no banner).
      await page.getByRole('tab', { name: lt.tabs.day }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(0);
      await page.getByRole('tab', { name: lt.tabs.trends }).click();
      await expect(page.getByRole('heading', { name: lt.trends.title, level: 1 })).toBeVisible();
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(0);
    });

    test('search works without Lithuanian letters; list shows name, kcal and protein per 100 g', async ({ page }) => {
      const b = await openFoods(page);
      await box(page).fill('kiausinis');
      await expect(page.getByText('Kiaušinis', { exact: true })).toBeVisible();
      await expect(page.getByText('100 g: 155 kcal · B 12,6 · R 10,6 · A 1,1')).toBeVisible();
      await expect(page.getByText(s.resultCount(1))).toBeVisible();
      expect(b.searches).toEqual(['kiausinis']);
      await expectFits(page);
      await shot(page, 'produktai-live-rezultatai', scheme);
    });

    test('waits for a pause in typing: one request, not one per letter', async ({ page }) => {
      const b = await openFoods(page);
      await box(page).pressSequentially('vistien', { delay: 40 });
      await expect(page.getByText('Vištienos krūtinėlė, kepta orkaitėje')).toBeVisible();
      expect(b.searches).toEqual(['vistien']);
    });

    test('a late old answer does not replace the newer one', async ({ page }) => {
      const b = await openFoods(page);
      await box(page).fill('ki'); // answered after 1.5 s with "Senas atsakymas"
      await expect.poll(() => b.searches.length).toBe(1);
      await box(page).fill('kiausinis');
      await expect(page.getByText('Kiaušinis', { exact: true })).toBeVisible();
      await page.waitForTimeout(2000);
      await expect(page.getByText('Senas atsakymas')).toHaveCount(0);
      await expect(page.getByText('Kiaušinis', { exact: true })).toBeVisible();
    });

    test('not found', async ({ page }) => {
      await openFoods(page);
      await box(page).fill('zzzz');
      await expect(page.getByText(s.noneTitle)).toBeVisible();
      await expectFits(page);
      await shot(page, 'produktai-live-nerasta', scheme);
    });

    test('no internet, then retry works', async ({ page }) => {
      const b = await openFoods(page);
      b.mode = 'offline';
      await box(page).fill('kiausinis');
      await expect(page.getByText(s.offlineTitle)).toBeVisible();
      await expectFits(page);
      await shot(page, 'produktai-live-nera-interneto', scheme);
      b.mode = 'ok';
      await page.getByRole('button', { name: lt.states.retry }).click();
      await expect(page.getByText('Kiaušinis', { exact: true })).toBeVisible();
    });

    test('server error, then retry works', async ({ page }) => {
      const b = await openFoods(page);
      b.mode = 'error';
      await box(page).fill('kiausinis');
      await expect(page.getByText(s.failedTitle)).toBeVisible();
      await shot(page, 'produktai-live-klaida', scheme);
      b.mode = 'ok';
      await page.getByRole('button', { name: lt.states.retry }).click();
      await expect(page.getByText('Kiaušinis', { exact: true })).toBeVisible();
    });

    test('expired login: own message, and the button leads back to the login', async ({ page }) => {
      const b = await openFoods(page);
      b.mode = 'expired';
      await box(page).fill('kiausinis');
      await expect(page.getByText(s.authTitle)).toBeVisible();
      await shot(page, 'produktai-live-baigesi-prisijungimas', scheme);
      await page.getByRole('button', { name: s.authAction }).click();
      await expect(page.getByRole('heading', { name: lt.auth.title, level: 1 })).toBeVisible();
    });

    test('product: all eight values, "be skaidulų", note, source, "nežinoma", no logging button', async ({ page }) => {
      await openFoods(page);
      await box(page).fill('krevet');
      await page.getByText('Krevetės, virtos').click();
      await expect(page).toHaveURL(new RegExp(`/produktas/${FAKE_FOOD_ID(4)}$`));
      await expect(page.getByRole('heading', { name: 'Krevetės, virtos', level: 1 })).toBeVisible();
      await expect(page.getByText(lt.product.live.withoutFibre)).toBeVisible();
      await expect(page.getByText('99 kcal', { exact: true })).toBeVisible();
      await expect(page.getByText('24 g', { exact: true })).toBeVisible();
      await expect(page.getByText(lt.common.unknown, { exact: true })).not.toHaveCount(0);
      await expect(page.getByText('Angliavandenių kiekis nežinomas.')).toBeVisible();
      await expect(page.getByText(lt.product.live.sourceValue('SR Legacy 2018-04'))).toBeVisible();
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(0);
      await expect(page.getByRole('button', { name: new RegExp(lt.product.logToDay) })).toHaveCount(0);
      await expectFits(page);
      await shot(page, 'produktas-live-nezinoma', scheme);
      await page.getByRole('button', { name: lt.common.back }).click();
      await expect(page.getByRole('heading', { name: lt.foods.title, level: 1 })).toBeVisible();
    });

    test('product with a doubtful value and a full set of numbers', async ({ page }) => {
      await openFoods(page);
      await page.goto(`/produktas/${FAKE_FOOD_ID(5)}`);
      await expect(page.getByRole('heading', { name: /Duona, viso grūdo/, level: 1 })).toBeVisible();
      await expect(page.getByText('Tikslesnės vertės – jūsų produkto etiketėje.')).toBeVisible();
      // the note already says it: the general line is not repeated
      await expect(page.getByText(`${lt.product.live.doubtful}`)).toHaveCount(0);
      await expect(page.getByText('252 kcal', { exact: true })).toBeVisible();
      await expectFits(page);
      await shot(page, 'produktas-live-abejotinas', scheme);
    });

    test('product that does not exist; and no internet on a product', async ({ page }) => {
      const b = await openFoods(page);
      await page.goto('/produktas/00000000-0000-4000-8000-0000000000ff');
      await expect(page.getByText(lt.product.notFoundTitle)).toBeVisible();
      await shot(page, 'produktas-live-nerastas', scheme);
      b.mode = 'offline';
      await page.goto(`/produktas/${FAKE_FOOD_ID(1)}`);
      await expect(page.getByText(lt.product.live.offlineTitle)).toBeVisible();
      await shot(page, 'produktas-live-nera-interneto', scheme);
    });
  });
}
