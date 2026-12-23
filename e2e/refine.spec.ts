import { expect, test, type Page } from '@playwright/test';

import { addDays, localDate } from '../src/domain/dates';
import { lt } from '../src/i18n/lt';
import { diaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { minFontSize, shot } from './helpers';

// Fast "Pridėti" and "Patikslinti" (a correction), for a photo and for a text: the published build with a made-up server.
test.use({ baseURL: 'http://localhost:8082' });

const CONSENT_KEY = 'eat.photo-consent.v2';
const EGG = FAKE_FOOD_ID(1);
const RICE_DRY = FAKE_FOOD_ID(7);
const RICE_COOKED = FAKE_FOOD_ID(8);
const TODAY = localDate(new Date());
const D1 = addDays(TODAY, -1);

const base = { prepared: 'unknown', include_by_default: true, suggested_food_id: null, estimate: null, warning: null };
const photoAnswer = (items: unknown[]) => ({ request_id: 'x', model: 'claude-test', dropped: 0, items });
const textAnswer = (items: unknown[]) => ({ request_id: 'x', model: 'claude-test', mode: 'text', today: TODAY, dropped: 0, items });
const EGG_LINE = { ...base, key: 'i1', name: 'kiaušinis', grams: 100, kind: 'food', match: 'matched', food_id: EGG, candidates: [{ food_id: EGG, name: 'Kiaušinis', state: 'paruoštas / virtas' }] };
// the AI is unsure which rice: a suggestion nothing warns about (goes in as "Įvertinta") ...
const RICE_SUGGESTED = {
  ...base, key: 'i2', name: 'ryžiai', grams: 150, kind: 'food', prepared: 'cooked', match: 'choose', food_id: null, suggested_food_id: RICE_COOKED,
  candidates: [{ food_id: RICE_DRY, name: 'Ryžiai, sausi', state: 'žalias / sausas' }, { food_id: RICE_COOKED, name: 'Ryžiai, virti', state: 'paruoštas / virtas' }],
};
// ... and one with a warning (cooked dish, raw product): goes in without a product, as "Neaišku"
const RICE_WARNED = { ...RICE_SUGGESTED, key: 'i3', name: 'virti makaronai', warning: 'state_mismatch', suggested_food_id: RICE_DRY, candidates: [{ food_id: RICE_DRY, name: 'Ryžiai, sausi', state: 'žalias / sausas' }] };
const SAUCE = { ...base, key: 'i4', name: 'padažas', grams: 40, kind: 'food', match: 'none', food_id: null, candidates: [], estimate: { kcal: 200, protein_g: 1, fat_g: 10, carbs_g: 20 } };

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

async function start(page: Page, path: '/foto' | '/tekstas', reply: unknown) {
  const diary = diaryBehaviour();
  const photo = photoBehaviour();
  photo.reply = { status: 200, body: reply };
  await page.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, 'yes'); sessionStorage.setItem('seeded', '1'); } }, CONSENT_KEY);
  await fakeSupabase(page, foodsBehaviour(), diary, photo);
  await page.goto(path);
  await signIn(page);
  // the sign-in must be finished before anything reloads the page
  await expect(page.getByRole('heading', { name: path === '/foto' ? lt.photo.startTitle : lt.text.startTitle, level: 2 })).toBeVisible();
  return { diary, photo };
}

async function photoToReview(page: Page) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: lt.photo.gallery }).click()]);
  await chooser.setFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
  await page.getByRole('button', { name: lt.photo.send }).click();
  await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
}

async function textToReview(page: Page, text = 'vakar kiaušinis ir ryžiai') {
  await page.getByLabel(lt.text.label).fill(text);
  await page.getByRole('button', { name: lt.text.send }).click();
  await expect(page.getByRole('heading', { name: lt.text.reviewTitle })).toBeVisible();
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

const correct = async (page: Page, text: string) => {
  await page.getByLabel(lt.refine.label).fill(text);
  await page.getByRole('button', { name: lt.refine.button }).click();
};

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`fast add and corrections, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('photo, "Pridėti" at once: unclear lines are logged with their own tags, nothing waits for a choice', async ({ page }) => {
      const { diary } = await start(page, '/foto', photoAnswer([EGG_LINE, RICE_SUGGESTED, RICE_WARNED, SAUCE]));
      await photoToReview(page);
      // what will happen to the unchosen lines is said before the tap
      await expect(page.getByText(lt.photo.fastSuggested(1))).toBeVisible();
      await expect(page.getByText(lt.photo.fastUnclear(1))).toBeVisible();
      await expect(page.getByText(lt.photo.chooseTag, { exact: true }).first()).toBeVisible(); // "Nepasirinkta" is text, not a colour
      await shot(page, 'pridekime-greitai', scheme);
      await expectFits(page);
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      expect(diary.logCalls).toBe(1);
      const by = (n: string) => diary.rows.find((r) => r.name === n || (typeof r.name === 'string' && r.name.startsWith(n)));
      expect(diary.rows).toHaveLength(4);
      expect(by('Kiaušinis')).toMatchObject({ confidence: 'estimated' });
      expect(diary.rows.find((r) => r.reference_food_id === RICE_COOKED)).toMatchObject({ confidence: 'estimated', grams: 150 }); // the suggestion nothing warned about
      expect(by('virti makaronai')).toMatchObject({ confidence: 'unclear', reference_food_id: null, kcal: null }); // the warned one: no product, values unknown
      expect(by('padažas')).toMatchObject({ confidence: 'unclear' });
      expect(diary.rows.some((r) => r.reference_food_id === RICE_DRY)).toBe(false); // the dry rice was never taken quietly
    });

    test('photo, "Patikslinti": a NEW request with the same picture, only the lines not changed by hand are replaced', async ({ page }) => {
      const { photo, diary } = await start(page, '/foto', photoAnswer([EGG_LINE, RICE_SUGGESTED, SAUCE]));
      await photoToReview(page);
      // the person types grams for the egg: that line is now theirs
      await page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`).fill('250');
      await shot(page, 'patikslinti-pries', scheme);
      await expectFits(page);
      photo.reply = { status: 200, body: photoAnswer([{ ...EGG_LINE, key: 'i1', name: 'omletas', grams: 80 }, { ...EGG_LINE, key: 'i2', name: 'kalakutiena', grams: 120 }]) };
      await correct(page, 'tai buvo kalakutiena');
      await expect(page.getByText(lt.refine.done)).toBeVisible();
      // a second, different request: new id, same picture, the correction and the lines (the egg locked)
      expect(photo.requests).toHaveLength(2);
      const [first, second] = photo.requests.map((r) => r.body);
      expect(second.request_id).not.toBe(first.request_id);
      expect(second.image_base64).toBe(first.image_base64);
      expect(second.correction).toBe('tai buvo kalakutiena');
      const prev = second.previous_answer!.items;
      expect(prev.find((i) => i.name === 'kiaušinis')).toMatchObject({ grams: 250, locked: true, product: 'Kiaušinis' });
      expect(prev.find((i) => i.name === 'ryžiai')).toMatchObject({ locked: false });
      // the egg stays as the person left it; the unlocked lines are the new ones
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`)).toHaveValue('250');
      await expect(page.getByLabel(`${lt.photo.lineGrams}: ryžiai`)).toHaveCount(0);
      await expect(page.getByLabel(`${lt.photo.lineGrams}: padažas`)).toHaveCount(0);
      await expect(page.getByLabel(`${lt.photo.lineGrams}: omletas`)).toHaveValue('80');
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kalakutiena`)).toHaveValue('120');
      await shot(page, 'patikslinti-po', scheme);
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      expect(diary.rows.map((r) => r.grams).sort((a, b) => (a as number) - (b as number))).toEqual([80, 120, 250]);
    });

    test('photo, a failed correction leaves the old review untouched, says why, and keeps the text', async ({ page }) => {
      const { photo } = await start(page, '/foto', photoAnswer([EGG_LINE, SAUCE]));
      await photoToReview(page);
      await page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`).fill('130');
      photo.reply = { status: 429, body: { error: 'day_limit' } };
      await correct(page, 'mažiau padažo');
      await expect(page.getByText(lt.photo.dayLimitTitle)).toBeVisible();
      await expect(page.getByText(lt.refine.failed)).toBeVisible();
      await shot(page, 'patikslinti-klaida', scheme);
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`)).toHaveValue('130');
      await expect(page.getByLabel(`${lt.photo.lineGrams}: padažas`)).toHaveValue('40');
      await expect(page.getByLabel(lt.refine.label)).toHaveValue('mažiau padažo');
      // a connection that is back: sending the same correction again keeps its request id (no second paid call for the same question)
      photo.reply = { status: 200, body: photoAnswer([{ ...SAUCE, grams: 20 }]) };
      await page.getByRole('button', { name: lt.refine.button }).click();
      await expect(page.getByText(lt.refine.done)).toBeVisible();
      expect(photo.requests).toHaveLength(3);
      expect(photo.requests[2].body.request_id).toBe(photo.requests[1].body.request_id);
      await expect(page.getByLabel(`${lt.photo.lineGrams}: padažas`)).toHaveValue('20');
    });

    test('text, "Patikslinti": the same text again with a new request id; a group whose day was moved is kept', async ({ page }) => {
      const eggs = { ...EGG_LINE, day: D1, meal: 'pusryciai' };
      const rice = { ...RICE_SUGGESTED, day: D1, meal: 'pietus' };
      const { photo, diary } = await start(page, '/tekstas', textAnswer([eggs, rice]));
      await textToReview(page);
      await expect(page.getByRole('button', { name: lt.text.log, exact: true })).toBeEnabled(); // the unchosen rice does not stop it
      // the breakfast group is moved a day earlier by the person
      await page.getByRole('button', { name: lt.text.dayPrev }).first().click();
      photo.reply = { status: 200, body: textAnswer([{ ...rice, key: 'i1', name: 'kalakutiena', match: 'matched', food_id: EGG, candidates: [{ food_id: EGG, name: 'Kiaušinis', state: '' }], suggested_food_id: null, day: D1, meal: 'vakariene' }]) };
      await shot(page, 'tekstas-patikslinti', scheme);
      await correct(page, 'pietums buvo kalakutiena');
      await expect(page.getByText(lt.refine.done)).toBeVisible();
      expect(photo.requests).toHaveLength(2);
      const [first, second] = photo.requests.map((r) => r.body);
      expect(second.request_id).not.toBe(first.request_id);
      expect(second).toMatchObject({ mode: 'text', text: 'vakar kiaušinis ir ryžiai', correction: 'pietums buvo kalakutiena' });
      expect(second.previous_answer!.items.find((i) => i.name === 'kiaušinis')).toMatchObject({ locked: true, day: addDays(D1, -1), meal: 'pusryciai' });
      expect(second.previous_answer!.items.find((i) => i.name === 'ryžiai')).toMatchObject({ locked: false, day: D1, meal: 'pietus' });
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`)).toBeVisible();
      await expect(page.getByLabel(`${lt.photo.lineGrams}: ryžiai`)).toHaveCount(0);
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kalakutiena`)).toBeVisible();
      await expectFits(page);
      await page.getByRole('button', { name: lt.text.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      const rows = diary.rows.map((r) => `${r.local_date} ${r.meal}`).sort();
      expect(rows).toEqual([`${addDays(D1, -1)} pusryciai`, `${D1} vakariene`]);
    });
  });
}

