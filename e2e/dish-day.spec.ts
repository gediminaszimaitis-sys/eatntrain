import { expect, test, type Page } from '@playwright/test';

import { localDate } from '../src/domain/dates';
import { lt } from '../src/i18n/lt';
import { diaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { minFontSize, shot } from './helpers';

// R2 2d-2: a prepared dish in Diena is one expandable row (delete and "Atšaukti" take the whole dish); "Išsaugoti kaip receptą".
test.use({ baseURL: 'http://localhost:8082' });

const CONSENT_KEY = 'eat.photo-consent.v2';
const EGG = FAKE_FOOD_ID(1);
const RICE_COOKED = FAKE_FOOD_ID(8);
const TODAY = localDate(new Date());
const DISH = 'Kiaušinių ir ryžių patiekalas';

const base = { prepared: 'cooked', include_by_default: true, suggested_food_id: null, estimate: null, warning: null, day: null, meal: null };
const egg = { ...base, key: 'i1', name: 'kiaušinis', grams: 100, kind: 'food', match: 'matched', food_id: EGG, candidates: [{ food_id: EGG, name: 'Kiaušinis', state: 'paruoštas / virtas' }], dish: DISH };
const rice = { ...base, key: 'i2', name: 'virti ryžiai', grams: 150, kind: 'food', match: 'matched', food_id: RICE_COOKED, candidates: [{ food_id: RICE_COOKED, name: 'Ryžiai, virti', state: 'paruoštas / virtas' }], dish: DISH };
const sauce = { ...base, key: 'i3', name: 'padažas', grams: 30, kind: 'food', match: 'none', food_id: null, candidates: [], estimate: { kcal: 200, protein_g: 1, fat_g: 10, carbs_g: 20 }, dish: DISH };
const juice = { ...base, key: 'i4', name: 'sultys', grams: 20, kind: 'food', match: 'none', food_id: null, candidates: [], estimate: { kcal: 40, protein_g: 0, fat_g: 0, carbs_g: 10 }, dish: null };
const answer = (items: unknown[]) => ({ request_id: 'x', model: 'claude-test', dropped: 0, items });

async function makeJpeg(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 480;
    const g = c.getContext('2d')!;
    g.fillStyle = '#c0803a'; g.fillRect(0, 0, 640, 480);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

/** A dish is logged from a photo (the real way to get one into the diary) and the person lands on Diena. */
async function loggedDish(page: Page, items: unknown[]) {
  const diary = diaryBehaviour();
  const photo = photoBehaviour();
  photo.reply = { status: 200, body: answer(items) };
  await page.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, 'yes'); sessionStorage.setItem('seeded', '1'); } }, CONSENT_KEY);
  await fakeSupabase(page, foodsBehaviour(), diary, photo);
  await page.goto('/foto');
  await signIn(page);
  await expect(page.getByRole('button', { name: lt.photo.gallery })).toBeVisible();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: lt.photo.gallery }).click()]);
  await chooser.setFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
  await page.getByRole('button', { name: lt.photo.send }).click();
  await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
  await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
  await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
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
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.getAttribute('aria-label') || el.textContent?.slice(0, 20) || el.tagName}: ${Math.round(r.width)}×${Math.round(r.height)}`);
      if (r.left < -0.5 || r.right > 360.5) out.push('outside window');
    });
    return out;
  });
  expect(bad, `small or outside: ${bad.join(', ')}`).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`dish in Diena, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('one row with the sums and tags in words; "Rodyti sudėtį"; delete takes all parts with ONE request and "Atšaukti" brings back exactly those', async ({ page }) => {
      const diary = await loggedDish(page, [egg, rice, sauce, juice]);
      expect(diary.rows.filter((r) => r.dish_id)).toHaveLength(3);
      const row = page.getByLabel(lt.dish.dayRowAria(DISH));
      await expect(row).toBeVisible();
      await expect(row.getByText(new RegExp(lt.dish.dayParts(3)))).toBeVisible();
      await expect(row.getByText(/Svoris: 280\s*g/)).toBeVisible(); // 100 + 150 + 30
      await expect(row.getByText(lt.status.unclear)).toBeVisible(); // the weakest part (the sauce has no product): a word, not only colour
      // the parts are hidden; the separate drink is a plain row
      await expect(page.getByRole('button', { name: `${lt.live.editEntry}: Ryžiai, virti` })).toHaveCount(0);
      await expect(page.getByRole('button', { name: `${lt.live.editEntry}: sultys` })).toBeVisible();
      await shot(page, 'patiekalas-diena', scheme);
      await expectFits(page);
      await page.getByRole('button', { name: lt.dish.showPartsAria(DISH) }).click();
      await expect(page.getByRole('button', { name: `${lt.live.editEntry}: Ryžiai, virti` })).toBeVisible();
      await shot(page, 'patiekalas-diena-sudetis', scheme);
      await expectFits(page);

      await page.getByRole('button', { name: lt.dish.dayDeleteAria(DISH) }).click();
      await expect(page.getByText(new RegExp(lt.dish.dayRemoved(DISH, 3).replace(/[()]/g, '\\$&')))).toBeVisible();
      await expect(page.getByLabel(lt.dish.dayRowAria(DISH))).toHaveCount(0);
      await expect(page.getByRole('button', { name: `${lt.live.editEntry}: sultys` })).toBeVisible(); // the drink stays
      expect(diary.rows.filter((r) => r.dish_id && r.deleted_at === null)).toHaveLength(0);
      expect(diary.rows.find((r) => r.name === 'sultys')?.deleted_at).toBeNull();
      expect(diary.patches.filter((p) => p.includes('dish_id'))).toHaveLength(1); // one request for the whole dish

      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByLabel(lt.dish.dayRowAria(DISH))).toBeVisible();
      expect(diary.rows.filter((r) => r.dish_id && r.deleted_at === null)).toHaveLength(3);
      expect(diary.patches.filter((p) => p.includes('dish_id'))).toHaveLength(2); // one more request for the undo
    });

    test('"Išsaugoti kaip receptą": the AI-estimate part blocks, "Be šių eilučių" leaves it out on purpose, the recipe is saved once and opens', async ({ page }) => {
      const diary = await loggedDish(page, [egg, rice, sauce]);
      await page.getByRole('button', { name: lt.dish.recipeButtonAria(DISH) }).click();
      await expect(page.getByText('⚠ ' + lt.dish.recipeProblem.no_product('padažas'))).toBeVisible();
      await expect(page.getByRole('button', { name: lt.dish.recipeSave })).toBeDisabled();
      await shot(page, 'patiekalas-receptas-blokas', scheme);
      await expectFits(page);
      await page.getByRole('button', { name: lt.dish.recipeLeaveOutAria('padažas') }).click();
      await expect(page.getByText(lt.dish.recipeLeftOut)).toBeVisible();
      await expect(page.getByLabel(lt.dish.recipeFinal)).toHaveValue('250'); // the parts that are in the recipe: 100 + 150
      const save = page.getByRole('button', { name: lt.dish.recipeSave });
      await expect(save).toBeEnabled();
      await save.dblclick(); // a double tap saves once
      await expect(page.getByText('✓ ' + lt.dish.recipeDone(DISH))).toBeVisible();
      await shot(page, 'patiekalas-receptas-issaugotas', scheme);
      await expectFits(page);
      expect(diary.saveBodies).toHaveLength(1);
      const body = diary.saveBodies[0] as { p_name: string; p_servings: number; p_final_weight_g: number; p_weighed: boolean; p_items: { reference_food_id?: string; grams: number }[] };
      expect(body).toMatchObject({ p_name: DISH, p_servings: 1, p_final_weight_g: 250, p_weighed: false });
      expect(body.p_items.map((i) => [i.reference_food_id, i.grams])).toEqual([[EGG, 100], [RICE_COOKED, 150]]);
      expect(diary.rows.filter((r) => r.dish_id && r.deleted_at === null)).toHaveLength(3); // the diary is not changed
      await page.getByRole('button', { name: lt.dish.recipeOpen }).click();
      await expect(page.getByRole('heading', { name: lt.recipes.editTitle, level: 1 })).toBeVisible();
      await expect(page.getByLabel(lt.recipes.name).first()).toHaveValue(DISH);
    });

    test('"Išsaugoti kaip receptą" with every part in the database saves at once; a refusal is shown and a retry keeps the same recipe', async ({ page }) => {
      const diary = await loggedDish(page, [egg, rice]);
      await page.getByRole('button', { name: lt.dish.recipeButtonAria(DISH) }).click();
      diary.refuseNextSave = 'servings_out_of_range';
      await page.getByRole('button', { name: lt.dish.recipeSave }).click();
      await expect(page.getByText('⚠ ' + lt.recipes.saveRefused.servings_out_of_range)).toBeVisible();
      await page.getByRole('button', { name: lt.dish.recipeSave }).click();
      await expect(page.getByText('✓ ' + lt.dish.recipeDone(DISH))).toBeVisible();
      expect(diary.saveBodies).toHaveLength(2);
      const [a, b] = diary.saveBodies as { p_recipe_id: string; p_items: { item_id: string }[] }[];
      expect(b.p_recipe_id).toBe(a.p_recipe_id); // the same recipe and the same ingredient ids
      expect(b.p_items.map((i) => i.item_id)).toEqual(a.p_items.map((i) => i.item_id));
      expect(diary.recipes).toHaveLength(1);
    });
  });
}
