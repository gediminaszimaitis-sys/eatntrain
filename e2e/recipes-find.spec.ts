import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOODS } from './fake-foods';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { shot } from './helpers';

// Recipes (R6 B3): found in the searches, in "Dažni" / "Neseniai" with "+", a deleted recipe is not offered, copying a recipe entry, leaving with unsaved changes.
// Only made-up recipes and a made-up server. The published build.
test.use({ baseURL: 'http://localhost:8082' });
const r = lt.recipes;
const RID = 'aaaaaaaa-0000-4000-8000-000000000001';
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Vilnius' });
const yesterday = new Date(Date.now() - 86400000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Vilnius' });
const tiny = (iso: string) => `${lt.copy.monthsShort[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/** One recipe (200 g of a made-up egg, 4 servings) and, when asked, one earlier entry of it ("last time: 1.5 servings"). */
function seeded(withEntry = true): DiaryBehaviour {
  const d = diaryBehaviour();
  d.recipes.push({ id: RID, name: 'Kiaušinių kepsnys', servings: 4, final_weight_g: 400, weighed: true, note: null, deleted_at: null });
  d.recipeItems.push({ id: 'aaaaaaaa-0000-4000-8000-0000000000a1', recipe_id: RID, food_id: null, reference_food_id: FAKE_FOODS[0].id as string, off_food_id: null, grams: 400, position: 0, deleted_at: null });
  if (withEntry) {
    d.rows.push({
      id: 'dddddddd-0000-4000-8000-000000000001', client_id: 'seed-1', batch_id: null, local_date: yesterday, meal: 'pietus', name: 'Kiaušinių kepsnys', recipe_id: RID,
      reference_food_id: null, food_id: null, off_food_id: null, confidence: 'verified', method: 'manual', note: null, grams: 150, basis: 'g', ml: null,
      portion_label: 'porcija', portion_count: 1.5, kcal: '232.5', protein_g: '18.9', fat_g: '15.9', carbs_g: '1.7', fiber_g: '0', sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null,
    });
  }
  return d;
}

async function start(page: Page, path: string, diary: DiaryBehaviour) {
  await fakeSupabase(page, foodsBehaviour(), diary, photoBehaviour());
  await page.goto(path);
  await signIn(page);
  await expect(page.getByLabel(lt.auth.email)).toBeHidden();
}
const tag = (page: Page) => page.getByText(r.tag, { exact: true });

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`finding recipes, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('the search of Produktai and of Įrašyti finds the recipe; the row opens it', async ({ page }) => {
      const diary = seeded(false);
      await start(page, '/produktai', diary);
      await page.getByLabel(lt.foods.search.label).fill('kepsn');
      await expect(tag(page)).toBeVisible();
      await shot(page, 'receptai-paieska', scheme);
      await page.getByLabel(`${r.tag}: Kiaušinių kepsnys`).click();
      await expect(page.getByLabel(r.name, { exact: true })).toHaveValue('Kiaušinių kepsnys');

      await page.goto('/irasyti');
      await page.getByLabel(lt.common.search).fill('kepsn');
      await expect(tag(page)).toBeVisible();
      await page.getByLabel(`${r.tag}: Kiaušinių kepsnys`).click();
      await page.getByLabel(r.logServings).fill('2');
      await page.getByRole('button', { name: r.logSubmit }).click();
      await expect(page.getByRole('heading', { name: lt.day.title }).first()).toBeVisible();
      expect(diary.rows).toHaveLength(1);
      expect(diary.rows[0]).toMatchObject({ name: 'Kiaušinių kepsnys', recipe_id: RID, grams: 200, portion_count: 2 });
    });

    test('Dažni and Neseniai: the recipe has its tag, "+" logs the last servings with the message and "Atšaukti"', async ({ page }) => {
      const diary = seeded();
      await start(page, '/irasyti', diary);
      await expect(page.getByText('Kiaušinių kepsnys')).toBeVisible();
      await expect(tag(page)).toBeVisible();
      await shot(page, 'receptai-dazni', scheme);
      await page.getByRole('button', { name: /^Įrašyti: Kiaušinių kepsnys/ }).click();
      await expect(page.getByText(/^✓ Įrašyta: Kiaušinių kepsnys, 1,5 × porcija/)).toBeVisible();
      expect((diary.logBodies[0] as { p_items: Record<string, unknown>[] }).p_items[0]).toMatchObject({ recipe_id: RID, portion_count: 1.5 });
      expect(diary.rows.filter((x) => x.local_date === today)).toHaveLength(1);
      await shot(page, 'receptai-dazni-irasyta', scheme);
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText(`✓ ${lt.live.undone}`)).toBeVisible();
      expect(diary.rows.filter((x) => x.local_date === today && x.deleted_at === null)).toHaveLength(0);
      await page.getByRole('tab', { name: lt.live.tabsRecent }).click();
      await expect(page.getByText('Kiaušinių kepsnys')).toBeVisible();
    });

    test('a deleted recipe disappears from the search, Dažni and Neseniai, and comes back with it; the old entry stays', async ({ page }) => {
      const diary = seeded();
      await start(page, '/irasyti', diary);
      await expect(page.getByText('Kiaušinių kepsnys')).toBeVisible();
      diary.recipes[0].deleted_at = '2026-12-16T10:00:00Z';
      await page.goto('/irasyti');
      await expect(page.getByRole('tab', { name: lt.live.tabsRecent })).toBeVisible();
      await expect(page.getByText('Kiaušinių kepsnys')).toHaveCount(0);
      await page.getByRole('tab', { name: lt.live.tabsRecent }).click();
      await expect(page.getByText('Kiaušinių kepsnys')).toHaveCount(0);
      await page.getByLabel(lt.common.search).fill('kepsn');
      await expect(page.getByText(lt.foods.search.noneTitle)).toBeVisible();
      await shot(page, 'receptai-istrintas-nerodomas', scheme);
      expect(diary.rows[0]).toMatchObject({ name: 'Kiaušinių kepsnys', deleted_at: null, kcal: '232.5' });
      diary.recipes[0].deleted_at = null;
      await page.goto('/irasyti');
      await expect(page.getByText('Kiaušinių kepsnys')).toBeVisible();
    });

    test('copying a day with a recipe entry keeps the recipe and its stored values', async ({ page }) => {
      const diary = seeded();
      await start(page, '/', diary);
      await page.getByRole('button', { name: lt.copy.asDayAria(tiny(yesterday), 'pietūs') }).click();
      await page.getByRole('button', { name: lt.copy.confirm(1, 'įrašas') }).click();
      await expect(page.getByText(`✓ ${lt.copy.done(1, 'įrašas', 'šiandien, pietūs')}`)).toBeVisible();
      const copy = diary.rows.find((x) => x.local_date === today);
      expect(copy).toMatchObject({ method: 'copy', recipe_id: RID, grams: 150, kcal: '232.5', portion_count: 1.5 });
      await shot(page, 'receptai-kopija', scheme);
    });

    test('leaving a recipe with unsaved changes asks first; "Likti ir tęsti" keeps them', async ({ page }) => {
      const diary = seeded(false);
      await start(page, '/receptai', diary);
      await page.getByRole('button', { name: /Kiaušinių kepsnys/ }).click();
      await expect(page.getByLabel(r.name, { exact: true })).toHaveValue('Kiaušinių kepsnys');
      // no change: back leaves at once
      await page.getByRole('button', { name: lt.common.back }).click();
      await expect(page.getByRole('heading', { name: r.title })).toBeVisible();
      await expect(page.getByText(r.leaveTitle)).toHaveCount(0);
      await page.getByRole('button', { name: /Kiaušinių kepsnys/ }).click();
      await expect(page.getByLabel(r.name, { exact: true })).toHaveValue('Kiaušinių kepsnys');
      await page.getByLabel(r.name, { exact: true }).fill('Kitas kepsnys');
      await page.getByRole('button', { name: lt.common.back }).click();
      await expect(page.getByText(r.leaveTitle)).toBeVisible();
      await page.getByRole('button', { name: r.leaveStay }).click();
      await expect(page.getByLabel(r.name, { exact: true })).toHaveValue('Kitas kepsnys');
      await page.getByRole('button', { name: lt.common.back }).click();
      await page.getByRole('button', { name: r.leaveGo }).click();
      await expect(page.getByText('Kitas kepsnys')).toHaveCount(0);
      expect(diary.saveBodies).toHaveLength(0);
    });

    test('the browser back button is held back the same way, and saving is not "leaving"', async ({ page }) => {
      const diary = seeded(false);
      await start(page, '/receptai', diary);
      await page.getByRole('button', { name: /Kiaušinių kepsnys/ }).click();
      await expect(page.getByLabel(r.name, { exact: true })).toHaveValue('Kiaušinių kepsnys');
      await page.getByLabel(r.name, { exact: true }).fill('Kitas kepsnys');
      await page.goBack();
      await expect(page.getByText(r.leaveTitle)).toBeVisible();
      await page.getByRole('button', { name: r.leaveStay }).click();
      await expect(page.getByLabel(r.name, { exact: true })).toHaveValue('Kitas kepsnys');
      // saving it is not "leaving": nothing is asked afterwards
      await page.getByRole('button', { name: r.save }).click();
      await expect(page.getByText(lt.status.verified).first()).toBeVisible();
      expect(diary.saveBodies).toHaveLength(1);
      await page.goBack();
      await expect(page.getByText(r.leaveTitle)).toHaveCount(0);
      await expect(page.getByRole('heading', { name: r.title })).toBeVisible();
    });
  });
}
