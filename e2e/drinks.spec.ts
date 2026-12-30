import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { minFontSize, openLog, shot } from './helpers';

// Drinks in ml: a label with a 100 ml column -> saved -> logged 330 ml -> the day says 330 ml and the right kcal -> corrected to 250 ml
// -> deleted -> brought back. The published build with a made-up server.
test.use({ baseURL: 'http://localhost:8082' });

const CONSENT_KEY = 'eat.photo-consent.v2';
const nutrients = (over: Record<string, unknown>) => ({ kj: null, kcal: null, protein_g: null, fat_g: null, carbs_g: null, sugar_g: null, sat_fat_g: null, fiber_g: null, salt_g: null, sodium_mg: null, less_than: [], ...over });
const variant = (over: Record<string, unknown>) => ({ form: 'as_sold', per_100g: null, per_100ml: null, per_portion: null, portion_g: null, portion_ml: null, ...over });
const labelBody = (name: string, variants: unknown[]) => ({ mode: 'label', request_id: 'x', dropped: 0, label: { name, brand: null, variants } });
const COLA = labelBody('Cola', [variant({ per_100ml: nutrients({ kcal: 42, protein_g: 0, fat_g: 0, carbs_g: 10.6, sugar_g: 10.6 }) })]);

async function makeJpeg(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1000; c.height = 800;
    const g = c.getContext('2d')!;
    g.fillStyle = '#eeeeee'; g.fillRect(0, 0, 1000, 800);
    g.fillStyle = '#222222'; g.fillRect(100, 100, 500, 200);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

async function start(page: Page, path: string, diary: DiaryBehaviour = diaryBehaviour()) {
  const photo = photoBehaviour();
  photo.reply = { status: 200, body: COLA };
  await page.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, 'yes'); sessionStorage.setItem('seeded', '1'); } }, CONSENT_KEY);
  await fakeSupabase(page, foodsBehaviour(), diary, photo);
  await page.goto(path);
  await signIn(page);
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

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });
// "330 ml" is written with a no-break space
const text = (t: string) => new RegExp(t.replace(/ /g, '[\\s\\u00A0]'));

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`drinks in ml, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('label with 100 ml -> saved -> 330 ml logged -> the day says 330 ml and 139 kcal -> 250 ml -> deleted -> brought back', async ({ page }) => {
      const diary = await start(page, '/mano-produktas?nuo=etikete');
      const buffer = await makeJpeg(page);
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: lt.own.labelGallery }).click()]);
      await chooser.setFiles({ name: 'etikete.jpg', mimeType: 'image/jpeg', buffer });
      await page.getByRole('button', { name: lt.photo.send }).click();

      // the label: kept per 100 ml, no density question
      await expect(field(page, lt.own.fields.kcal)).toHaveValue('42');
      await expect(page.getByText(lt.own.valuesTitleMl)).toBeVisible();
      await expectFits(page);
      await shot(page, 'gerimai-etikete', scheme);
      await field(page, lt.own.packageMlLabel).fill('330');
      await page.getByRole('button', { name: lt.own.save }).click();

      // the product page: values per 100 ml, an amount in ml, the whole package as a quick button
      await expect(page.getByText(lt.product.live.per100TitleMl)).toBeVisible();
      expect(diary.foods).toHaveLength(1);
      expect(diary.foods[0]).toMatchObject({ name: 'Cola', basis: 'ml', package_ml: 330, kcal_per100: 42 });
      await expect(page.getByRole('radio', { name: text('Visa pakuotė \\(330 ml\\)') })).toBeVisible();
      await expect(field(page, lt.live.formGramsLabel)).toHaveCount(0);
      await expectFits(page);
      await shot(page, 'gerimai-produktas', scheme);
      await page.getByRole('radio', { name: text('Visa pakuotė \\(330 ml\\)') }).click();
      await expect(field(page, lt.live.formMlLabel)).toHaveValue('330');
      await page.getByRole('button', { name: lt.live.formSubmit }).click();

      // the day: 330 ml and the right kcal (42 x 3.3 = 138.6)
      await expect(page.getByText(text('330 ml · 139 kcal'))).toBeVisible();
      const item = (diary.logBodies[0] as { p_items: Record<string, unknown>[] }).p_items[0];
      expect(item).toMatchObject({ food_id: diary.foods[0].id, ml: 330 });
      expect(item).not.toHaveProperty('grams');
      expect(diary.rows[0]).toMatchObject({ basis: 'ml', ml: 330, grams: null });
      await expectFits(page);
      await shot(page, 'gerimai-diena', scheme);

      // corrected to 250 ml (only the ml column is written)
      await page.getByRole('button', { name: `${lt.live.editEntry}: Cola` }).click();
      const editor = page.getByTestId('entry-editor');
      await expect(editor.getByLabel(lt.live.mlLabel)).toHaveValue('330');
      await editor.getByLabel(lt.live.mlLabel).fill('250');
      await shot(page, 'gerimai-taisymas', scheme);
      await page.getByRole('button', { name: lt.live.save }).click();
      await expect(page.getByText(text('250 ml · 105 kcal'))).toBeVisible();
      expect(diary.rows[0]).toMatchObject({ basis: 'ml', ml: 250, grams: null });
      expect(diary.patches.every((q) => q.includes('id=eq.'))).toBe(true);

      // deleted, then brought back with "Atšaukti"
      await page.getByRole('button', { name: `${lt.live.editEntry}: Cola` }).click();
      await page.getByRole('button', { name: new RegExp(lt.live.remove) }).click();
      await expect(page.getByText(`${lt.live.removed('Cola')}`)).toBeVisible();
      expect(diary.rows[0].deleted_at).not.toBeNull();
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText(text('250 ml · 105 kcal'))).toBeVisible();
      expect(diary.rows[0].deleted_at).toBeNull();
    });

    test('Įrašyti: a drink shows its ml next to "+" and "+" writes exactly those ml', async ({ page }) => {
      const diary = diaryBehaviour();
      diary.foods.push({ id: 'cccccccc-0000-4000-8000-000000000001', name: 'Cola', brand: null, verification: 'verified', value_origin: 'label', form: null, basis: 'ml', package_ml: 330, serving_ml: null, kcal_per100: 42, protein_g_per100: 0, fat_g_per100: 0, carbs_g_per100: 10.6, sugar_g_per100: 10.6, extra_nutrients: {}, deleted_at: null });
      await start(page, '/produktas/cccccccc-0000-4000-8000-000000000001', diary);
      await field(page, lt.live.formMlLabel).fill('330');
      await page.getByRole('button', { name: lt.live.formSubmit }).click();
      await expect(page.getByText(/^Įrašyta: Cola/)).toBeVisible();
      await openLog(page);
      // Diena stays mounted behind the log screen (inactive tabs are kept), so look inside the log list row
      await expect(page.getByRole('link', { name: 'Atidaryti: Cola' }).getByText(text('330 ml · '))).toBeVisible();
      await page.getByRole('button', { name: /^Įrašyti: Cola/ }).click();
      await expect.poll(() => diary.rows.length).toBe(2);
      expect(diary.rows[1]).toMatchObject({ basis: 'ml', ml: 330, grams: null });
      await expectFits(page);
      await shot(page, 'gerimai-irasyti', scheme);
    });
  });
}
