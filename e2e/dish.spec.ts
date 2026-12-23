import { expect, test, type Page } from '@playwright/test';

import { localDate } from '../src/domain/dates';
import { lt } from '../src/i18n/lt';
import { diaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { minFontSize, shot } from './helpers';

// R2 2d: a prepared dish in the review (photo and text): one card with sums, "Rodyti sudėtį", logged with one dish id.
test.use({ baseURL: 'http://localhost:8082' });

const CONSENT_KEY = 'eat.photo-consent.v2';
const EGG = FAKE_FOOD_ID(1);
const RICE_COOKED = FAKE_FOOD_ID(8);
const TODAY = localDate(new Date());
const DISH = 'Kiaušinių ir ryžių patiekalas';

const base = { prepared: 'cooked', include_by_default: true, suggested_food_id: null, estimate: null, warning: null, day: null, meal: null };
const parts = [
  { ...base, key: 'i1', name: 'kiaušinis', grams: 100, kind: 'food', match: 'matched', food_id: EGG, candidates: [{ food_id: EGG, name: 'Kiaušinis', state: 'paruoštas / virtas' }], dish: DISH },
  { ...base, key: 'i2', name: 'virti ryžiai', grams: 150, kind: 'food', match: 'matched', food_id: RICE_COOKED, candidates: [{ food_id: RICE_COOKED, name: 'Ryžiai, virti', state: 'paruoštas / virtas' }], dish: DISH },
  { ...base, key: 'i3', name: 'padažas', grams: 30, kind: 'food', match: 'none', food_id: null, candidates: [], estimate: { kcal: 200, protein_g: 1, fat_g: 10, carbs_g: 20 }, dish: DISH },
  { ...base, key: 'i4', name: 'sultys', grams: 20, kind: 'food', match: 'none', food_id: null, candidates: [], estimate: { kcal: 40, protein_g: 0, fat_g: 0, carbs_g: 10 }, dish: null },
];
const PHOTO = { request_id: 'x', model: 'claude-test', dropped: 0, items: parts };
const TEXT = { ...PHOTO, mode: 'text', today: TODAY };

async function start(page: Page, path: string, body: unknown) {
  const diary = diaryBehaviour();
  const photo = photoBehaviour();
  photo.reply = { status: 200, body };
  await page.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, 'yes'); sessionStorage.setItem('seeded', '1'); } }, CONSENT_KEY);
  await fakeSupabase(page, foodsBehaviour(), diary, photo);
  await page.goto(path);
  await signIn(page);
  return { diary, photo };
}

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

async function photoToReview(page: Page) {
  await expect(page.getByRole('button', { name: lt.photo.gallery })).toBeVisible();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: lt.photo.gallery }).click()]);
  await chooser.setFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
  await page.getByRole('button', { name: lt.photo.send }).click();
  await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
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
  test.describe(`dish card, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('photo: one card with sums and the weakest tag, "Rodyti sudėtį", then "Pridėti" logs the parts with one dish id', async ({ page }) => {
      const { diary } = await start(page, '/foto', PHOTO);
      await photoToReview(page);
      // one card: the name, the weight of the three parts (100 + 150 + 30), the weakest tag ("Neaišku": the sauce has no product)
      await expect(page.getByLabel(lt.dish.nameLabel)).toHaveValue(DISH);
      await expect(page.getByText('280 g', { exact: true })).toBeVisible();
      await expect(page.getByText(lt.dish.parts(3))).toBeVisible();
      await expect(page.getByText(lt.status.unclear).first()).toBeVisible();
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`)).toHaveCount(0);
      await shot(page, 'patiekalas-kortele', scheme);
      await expectFits(page);
      await page.getByRole('button', { name: lt.dish.showPartsAria(DISH) }).click();
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`)).toBeVisible();
      await expect(page.getByLabel(`${lt.photo.lineGrams}: padažas`)).toBeVisible();
      await shot(page, 'patiekalas-sudetis', scheme);
      await expectFits(page);
      // a part changes the card total
      await page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`).fill('200');
      await expect(page.getByText('380 g', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      expect(diary.rows).toHaveLength(4);
      const dish = diary.rows.filter((r) => r.dish_id !== null);
      expect(dish).toHaveLength(3);
      expect(new Set(dish.map((r) => r.dish_id)).size).toBe(1);
      expect(new Set(dish.map((r) => r.dish_name))).toEqual(new Set([DISH]));
      expect(diary.rows.find((r) => r.name === 'sultys')?.dish_id).toBeNull(); // a separate food is not in the dish
      expect(diary.logBodies).toHaveLength(1);
    });

    test('photo: a renamed dish is logged with the new name; undo takes the whole meal back', async ({ page }) => {
      const { diary } = await start(page, '/foto', PHOTO);
      await photoToReview(page);
      await page.getByLabel(lt.dish.nameLabel).fill('Mano pietūs');
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      expect(new Set(diary.rows.filter((r) => r.dish_id).map((r) => r.dish_name))).toEqual(new Set(['Mano pietūs']));
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText(lt.photo.undone)).toBeVisible();
      await expect.poll(() => diary.rows.filter((r) => r.deleted_at === null).length).toBe(0);
    });

    test('photo: a blank name stops "Pridėti" and says why', async ({ page }) => {
      const { diary } = await start(page, '/foto', PHOTO);
      await photoToReview(page);
      await page.getByLabel(lt.dish.nameLabel).fill('   ');
      await expect(page.getByText(lt.dish.nameError)).toBeVisible();
      await expect(page.getByRole('button', { name: lt.photo.log, exact: true })).toBeDisabled();
      expect(diary.logCalls).toBe(0);
    });

    test('photo: a lost reply is retried with the same dish id (no second dish)', async ({ page }) => {
      const { diary } = await start(page, '/foto', PHOTO);
      await photoToReview(page);
      diary.loseNextReply = true;
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page.getByText(lt.photo.offlineTitle).first()).toBeVisible();
      await page.getByRole('button', { name: lt.states.retry }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      expect(diary.rows).toHaveLength(4);
      expect(new Set(diary.rows.filter((r) => r.dish_id).map((r) => r.dish_id)).size).toBe(1);
      const ids = diary.logBodies.map((b) => (b.p_items as { dish_id?: string }[]).map((i) => i.dish_id ?? null));
      expect(ids[1]).toEqual(ids[0]);
    });

    test('text: the dish card is in its group and the parts are logged with one dish id', async ({ page }) => {
      const { diary } = await start(page, '/tekstas', TEXT);
      await expect(page.getByRole('heading', { name: lt.text.startTitle, level: 2 })).toBeVisible();
      await page.getByLabel(lt.text.label).fill('Valgiau kiaušinių ir ryžių patiekalą su padažu ir gėriau sultis.');
      await page.getByRole('button', { name: lt.text.send }).click();
      await expect(page.getByRole('heading', { name: lt.text.reviewTitle })).toBeVisible();
      await expect(page.getByLabel(lt.dish.nameLabel)).toHaveValue(DISH);
      await expect(page.getByText('280 g', { exact: true })).toBeVisible();
      await shot(page, 'patiekalas-tekstas', scheme);
      await expectFits(page);
      await page.getByRole('button', { name: lt.dish.showPartsAria(DISH) }).click();
      await expect(page.getByLabel(`${lt.photo.lineGrams}: virti ryžiai`)).toBeVisible();
      await page.getByRole('button', { name: lt.text.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      const dish = diary.rows.filter((r) => r.dish_id !== null);
      expect(dish).toHaveLength(3);
      expect(new Set(dish.map((r) => r.dish_id)).size).toBe(1);
    });

    test('an answer without dishes (an older one) has no card and logs without dish keys', async ({ page }) => {
      const old = { ...PHOTO, items: parts.map(({ dish: _d, ...rest }) => rest) };
      const { diary } = await start(page, '/foto', old);
      await photoToReview(page);
      await expect(page.getByLabel(lt.dish.nameLabel)).toHaveCount(0);
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      expect(diary.rows.every((r) => r.dish_id === null)).toBe(true);
    });
  });
}
