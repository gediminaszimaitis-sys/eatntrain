import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { minFontSize, shot } from './helpers';

// Recipes (R6 B2): make a recipe, see the values the (made-up) server counted, log it to the day, change it, delete it and bring it back.
// Only made-up products and a made-up server. The published build.
test.use({ baseURL: 'http://localhost:8082' });
const r = lt.recipes;

async function start(page: Page, path: string, diary: DiaryBehaviour = diaryBehaviour()) {
  await fakeSupabase(page, foodsBehaviour(), diary, photoBehaviour());
  await page.goto(path);
  // wait for the app (the "Diena" heading) before anything else: a reload right after the click would cut the sign-in off
  await signIn(page);
  await expect(page.getByLabel(lt.auth.email)).toBeHidden();
  return diary;
}

async function expectFits(page: Page) {
  const w = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
  expect(w.c).toBe(360);
  expect(w.s).toBeLessThanOrEqual(360);
  expect(await minFontSize(page)).toBeGreaterThanOrEqual(12);
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll<HTMLElement>('[role=button],[role=radio],[role=checkbox],input,textarea').forEach((el) => {
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) return;
      if (b.height < 43.5 || b.width < 43.5) out.push(`${el.getAttribute('aria-label') || el.textContent?.slice(0, 20) || el.tagName}: ${Math.round(b.width)}×${Math.round(b.height)}`);
      if (b.left < -0.5 || b.right > 360.5) out.push('outside window');
    });
    return out;
  });
  expect(bad, `small or outside: ${bad.join(', ')}`).toEqual([]);
}
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });
const kcalRow = (page: Page) => page.getByTestId('recipe-value-kcal');

async function addEgg(page: Page, grams: string) {
  await page.getByRole('button', { name: r.addIngredient }).click();
  await field(page, lt.photo.searchLabel).fill('kiaus');
  await page.getByRole('button', { name: /Kiaušinis/ }).first().click();
  await field(page, r.ingredientGrams('Kiaušinis')).fill(grams);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`recipes, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('make → values from the server → log to the day → appears in Diena → change → delete and undo', async ({ page }) => {
      const diary = await start(page, '/produktai');
      await page.getByRole('button', { name: r.open }).click();
      await expect(page.getByText(r.emptyTitle)).toBeVisible();
      await expectFits(page);
      await shot(page, 'receptai-tuscia', scheme);

      await page.getByRole('button', { name: r.add }).first().click();
      await expect(page.getByText(r.valuesNone)).toBeVisible();
      await page.getByRole('button', { name: r.save }).click();
      await expect(page.getByText(r.nameNeeded)).toBeVisible();
      await field(page, r.name).fill('Kiaušinių kepsnys');
      await field(page, r.servings).fill('5');
      await addEgg(page, '200');
      await field(page, r.finalWeight).fill('500');
      await page.getByRole('checkbox', { name: r.weighed }).click();
      await expectFits(page);
      await shot(page, 'receptas-forma', scheme);
      await page.getByRole('button', { name: r.save }).click();

      // saved: the screen reopens on the recipe, the values are the server's: 200 g x 155 kcal / 500 g = 62 kcal per 100 g, 100 g serving
      await expect(page.getByText(lt.status.verified)).toBeVisible();
      await expect(kcalRow(page)).toContainText('62');
      expect(diary.recipes).toHaveLength(1);
      expect(diary.recipes[0]).toMatchObject({ name: 'Kiaušinių kepsnys', servings: 5, final_weight_g: 500, weighed: true });
      expect(diary.saveBodies).toHaveLength(1);
      expect(JSON.stringify(diary.saveBodies[0])).not.toMatch(/kcal/);
      await expectFits(page);
      await shot(page, 'receptas-vertes', scheme);

      // log 2 servings (= 200 g = 124 kcal) to the day
      await field(page, r.logServings).fill('2');
      await expect(page.getByText(/Bus įrašyta/)).toBeVisible();
      await page.getByRole('button', { name: r.logSubmit }).click();
      await expect(page.getByRole('heading', { name: lt.day.title }).first()).toBeVisible();
      await expect(page.getByText(/Kiaušinių kepsnys/).first()).toBeVisible();
      expect(diary.logBodies).toHaveLength(1);
      expect((diary.logBodies[0] as { p_items: Record<string, unknown>[] }).p_items[0]).toMatchObject({ recipe_id: diary.recipes[0].id, portion_count: 2 });
      expect(diary.rows).toHaveLength(1);
      expect(diary.rows[0]).toMatchObject({ name: 'Kiaušinių kepsnys', grams: 200, kcal: '124' });
      await shot(page, 'receptas-dienoje', scheme);

      // change: more egg → new values
      await page.goto('/receptai');
      await expect(page.getByText('Kiaušinių kepsnys')).toBeVisible();
      await expectFits(page);
      await shot(page, 'receptai-sarasas', scheme);
      await page.getByRole('button', { name: /Kiaušinių kepsnys/ }).click();
      await field(page, r.ingredientGrams('Kiaušinis')).fill('300');
      await page.getByRole('button', { name: r.save }).click();
      await expect(kcalRow(page)).toContainText('93');
      expect(diary.saveBodies).toHaveLength(2);
      // the old diary entry keeps its own copy of the values
      expect(diary.rows[0]).toMatchObject({ kcal: '124' });

      // delete, then bring it back
      await page.getByRole('button', { name: r.delete }).click();
      await expect(page.getByText(r.deleted('Kiaušinių kepsnys'))).toBeVisible();
      await expect(page.getByText(r.emptyTitle)).toBeVisible();
      await shot(page, 'receptas-istrintas', scheme);
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText(r.restored('Kiaušinių kepsnys'))).toBeVisible();
      expect(diary.recipes[0].deleted_at).toBeNull();
      await page.goto('/receptai');
      await expect(page.getByText('Kiaušinių kepsnys')).toBeVisible();
    });

    test('a failed save says so and keeps what was typed; pressing again is the same recipe', async ({ page }) => {
      const diary = await start(page, '/receptas');
      await field(page, r.name).fill('Mano patiekalas');
      await addEgg(page, '100');
      diary.refuseNextSave = 'product_not_found';
      await page.getByRole('button', { name: r.save }).click();
      await expect(page.getByText(r.saveRefused.product_not_found)).toBeVisible();
      await expect(field(page, r.name)).toHaveValue('Mano patiekalas');
      await expectFits(page);
      await shot(page, 'receptas-klaida', scheme);
      // the same press again goes through (and is the same recipe)
      await page.getByRole('button', { name: r.save }).click();
      await expect(page.getByText(lt.status.estimated).first()).toBeVisible();
      expect(diary.recipes).toHaveLength(1);
      expect(diary.saveBodies[0]).toMatchObject({ p_recipe_id: diary.recipes[0].id });
      expect(diary.saveBodies[1]).toMatchObject({ p_recipe_id: diary.recipes[0].id });
      // no final weight: only a prediction, said so
      await expect(page.getByText(/Tai prielaida/)).toBeVisible();
    });
  });
}
