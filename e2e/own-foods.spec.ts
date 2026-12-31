import { expect, test, type Page } from '@playwright/test';

import { jpegMetadata } from '../src/domain/photo-image';
import { lt } from '../src/i18n/lt';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { minFontSize, shot } from './helpers';

// Own products: add by hand or from a label photo, check, change, delete, log. The published build with a made-up server.
test.use({ baseURL: 'http://localhost:8082' });

const CONSENT_KEY = 'eat.photo-consent.v2';
const nutrients = (over: Record<string, unknown>) => ({ kj: null, kcal: null, protein_g: null, fat_g: null, carbs_g: null, sugar_g: null, sat_fat_g: null, fiber_g: null, salt_g: null, sodium_mg: null, less_than: [], ...over });
const variant = (over: Record<string, unknown>) => ({ form: 'as_sold', per_100g: null, per_100ml: null, per_portion: null, portion_g: null, portion_ml: null, ...over });
const labelBody = (name: string, variants: unknown[]) => ({ mode: 'label', request_id: 'x', dropped: 0, label: { name, brand: 'Pienas', variants } });
const YOGURT = labelBody('Jogurtas', [variant({ per_100g: nutrients({ kj: 251, protein_g: 4, fat_g: 0.5, carbs_g: 5, sugar_g: 4, sodium_mg: 40, less_than: ['fat_g'] }) })]);
const RICE = labelBody('Ryžiai', [
  variant({ form: 'dry', per_100g: nutrients({ kcal: 350, protein_g: 7, fat_g: 1, carbs_g: 77 }) }),
  variant({ form: 'prepared', per_100g: nutrients({ kcal: 120, protein_g: 2.5, fat_g: 0.3, carbs_g: 26 }) }),
]);

async function makeJpeg(page: Page, width: number, height: number): Promise<Buffer> {
  const b64 = await page.evaluate(([w, h]) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    g.fillStyle = '#eeeeee'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#222222'; g.fillRect(w / 8, h / 8, w / 2, h / 4);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  }, [width, height] as const);
  return Buffer.from(b64, 'base64');
}
const jpegSize = (b: Buffer): { width: number; height: number } => {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i += 1; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error('no frame header');
};

async function start(page: Page, path: string, opts: { label?: unknown; diary?: DiaryBehaviour } = {}) {
  const diary = opts.diary ?? diaryBehaviour();
  const photo = photoBehaviour();
  photo.reply = { status: 200, body: opts.label ?? YOGURT };
  await page.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, 'yes'); sessionStorage.setItem('seeded', '1'); } }, CONSENT_KEY);
  await fakeSupabase(page, foodsBehaviour(), diary, photo);
  await page.goto(path);
  await signIn(page);
  return { diary, photo };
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

/** Label photo chosen and read; waits for the form. */
async function readLabel(page: Page, size = { w: 2400, h: 1800 }) {
  const buffer = await makeJpeg(page, size.w, size.h);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: lt.own.labelGallery }).click()]);
  await chooser.setFiles({ name: 'etikete.jpg', mimeType: 'image/jpeg', buffer });
  await page.getByRole('button', { name: lt.photo.send }).click();
}
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });
const own = (diary: DiaryBehaviour) => diary.foods as Record<string, unknown>[];

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`own products, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('Produktai: a clear "Pridėti savo produktą" with two ways; the form asks before throwing typed data away', async ({ page }) => {
      await start(page, '/produktai');
      await expect(page.getByRole('button', { name: lt.own.add })).toBeVisible();
      await expect(page.getByText(lt.own.listEmpty)).toBeVisible();
      await expectFits(page);
      await shot(page, 'mano-produktai-tuscia', scheme);
      await page.getByRole('button', { name: lt.own.add }).click();
      await expect(page.getByRole('button', { name: lt.own.pathLabel })).toBeVisible();
      await expect(page.getByRole('button', { name: lt.own.pathHand })).toBeVisible();
      await expectFits(page);
      await shot(page, 'mano-du-keliai', scheme);
      await page.getByRole('button', { name: lt.own.pathHand }).click();
      await field(page, lt.own.name).fill('Mano sriuba');
      await page.getByRole('button', { name: lt.common.back }).click();
      await expect(page.getByText(lt.own.leaveTitle)).toBeVisible();
      await expectFits(page);
      await shot(page, 'mano-atgal-ispejimas', scheme);
      await page.getByRole('button', { name: lt.own.leaveStay }).click();
      await expect(field(page, lt.own.name)).toHaveValue('Mano sriuba');
    });

    test('by hand: saved once even with a double tap, unknown stays unknown, logged by food_id as "Įvertinta"', async ({ page }) => {
      const { diary } = await start(page, '/mano-produktas?nuo=ranka');
      await field(page, lt.own.name).fill('Mano sriuba');
      await field(page, lt.own.fields.kcal).fill('45');
      await field(page, lt.own.fields.protein).fill('2,5');
      await expectFits(page);
      await shot(page, 'mano-forma-ranka', scheme);
      await page.getByRole('button', { name: lt.own.save }).dblclick();
      await expect(page.getByText(lt.own.statusManual)).toBeVisible();
      expect(diary.foodWrites.filter((w) => w.method === 'POST')).toHaveLength(1);
      expect(own(diary)).toHaveLength(1);
      expect(own(diary)[0]).toMatchObject({ name: 'Mano sriuba', kcal_per100: 45, protein_g_per100: 2.5, fat_g_per100: null, salt_g_per100: null, verification: 'unverified', value_origin: 'manual' });
      await expect(page.getByText(lt.own.tag).first()).toBeVisible();
      await expectFits(page);
      await shot(page, 'mano-produktas', scheme);
      // log 200 g: by food_id, never as a reference product
      await field(page, lt.live.formGramsLabel).fill('200');
      await page.getByRole('button', { name: lt.live.formSubmit }).click();
      await expect(page.getByText(/Mano sriuba/).first()).toBeVisible();
      const item = (diary.logBodies[0] as { p_items: Record<string, unknown>[] }).p_items[0];
      expect(item).toMatchObject({ food_id: own(diary)[0].id, grams: 200 });
      expect(item).not.toHaveProperty('reference_food_id');
      expect(diary.rows[0]).toMatchObject({ confidence: 'estimated', food_id: own(diary)[0].id });
    });

    test('from a label photo: big picture without place data, converted values shown, "<" kept, not ticked; the tick is a second step', async ({ page }) => {
      const { diary, photo } = await start(page, '/mano-produktas?nuo=etikete');
      await readLabel(page);
      await expect(field(page, lt.own.fields.kcal)).toHaveValue('60'); // 251 kJ / 4.184
      await expect(field(page, lt.own.fields.salt)).toHaveValue('0,1'); // 40 mg x 2.5
      await expect(field(page, lt.own.fields.fat)).toHaveValue('0,5'); // "< 0,5 g" is not 0
      await expect(page.getByText(lt.own.column100g)).toBeVisible();
      await expect(page.getByText(/Energija perskaičiuota iš kJ/)).toBeVisible();
      await expect(page.getByText(/Druska perskaičiuota iš natrio/)).toBeVisible();
      await expect(page.getByText('≤ ' + lt.own.upperLimit)).toBeVisible();
      await expect(page.getByRole('checkbox', { name: lt.own.tick })).not.toBeChecked();
      // the sent picture: about 2000 px, no EXIF/GPS
      const sent = Buffer.from(photo.requests[0].body.image_base64, 'base64');
      expect((photo.requests[0].body as unknown as { mode: string }).mode).toBe('label');
      const size = jpegSize(sent);
      expect(Math.max(size.width, size.height)).toBe(2000);
      expect(jpegMetadata(sent).filter((m) => m !== 'icc')).toEqual([]);
      await expectFits(page);
      await shot(page, 'mano-forma-etikete', scheme);
      // saved without the tick
      await page.getByRole('button', { name: lt.own.save }).click();
      await expect(page.getByText(lt.own.statusLabel)).toBeVisible();
      expect(own(diary)[0]).toMatchObject({ verification: 'unverified', value_origin: 'label', kcal_per100: 60, fat_g_per100: 0.5 });
      await expect(page.getByText(lt.status.estimated)).toBeVisible();
      // changed + ticked: values first, the tick afterwards
      await page.getByRole('button', { name: lt.own.editButton }).click();
      await field(page, lt.own.fields.protein).fill('4,2');
      await page.getByRole('checkbox', { name: lt.own.tick }).click();
      await expect(page.getByRole('checkbox', { name: lt.own.tick })).toBeChecked();
      await page.getByRole('button', { name: lt.own.save }).click();
      await expect(page.getByText(lt.own.statusVerified)).toBeVisible();
      const writes = diary.foodWrites.filter((w) => w.method === 'PATCH').map((w) => Object.keys(w.body).includes('verification'));
      expect(writes).toEqual([false, true]);
      await shot(page, 'mano-patikrintas', scheme);
      // changing a value again takes the tick away
      await page.getByRole('button', { name: lt.own.editButton }).click();
      await expect(page.getByRole('checkbox', { name: lt.own.tick })).toBeChecked();
      await field(page, lt.own.fields.fat).fill('0,6');
      await expect(page.getByRole('checkbox', { name: lt.own.tick })).not.toBeChecked();
    });

    test('a per 100 ml label is saved as 100 ml (no density question)', async ({ page }) => {
      await start(page, '/mano-produktas?nuo=etikete', { label: labelBody('Sultys', [variant({ per_100ml: nutrients({ kcal: 46, protein_g: 0.5, fat_g: 0, carbs_g: 10.5, sugar_g: 10.5 }) })]) });
      await readLabel(page, { w: 1000, h: 800 });
      await expect(field(page, lt.own.fields.kcal)).toHaveValue('46');
      await expect(page.getByText(lt.own.valuesTitleMl)).toBeVisible();
      await expect(page.getByText(/Paimtas stulpelis: „100 ml“/)).toBeVisible();
      await expectFits(page);
      await shot(page, 'mano-100ml', scheme);
    });

    // the owner's real test (2026-12-29): the AI read fat 25 where 15 is printed (106,7 g in 100 g is impossible)
    test('a label whose numbers cannot be right is marked, not saved silently; correcting the fat clears it', async ({ page }) => {
      const JACOBS = labelBody('Kavos mišinys', [variant({ per_100g: nutrients({ kj: 1847, fat_g: 25, carbs_g: 74, protein_g: 7.7, sugar_g: 63, sat_fat_g: 15 }) })]);
      const { diary } = await start(page, '/mano-produktas?nuo=etikete', { label: JACOBS });
      await readLabel(page);
      await expect(page.getByTestId('label-check')).toBeVisible();
      await expect(page.getByText(lt.own.check.macros('106,7', 'g'))).toBeVisible();
      // three marked fields (fat, carbohydrate, protein), each with its own words; the fine ones are not marked
      await expect(page.getByRole('alert').filter({ hasText: lt.own.check.fieldMark })).toHaveCount(1 + 3);
      await expectFits(page);
      await shot(page, 'mano-etikete-patikra', scheme);
      await page.getByRole('button', { name: lt.own.save }).click();
      await expect(page.getByText(lt.own.problem.fix)).toBeVisible();
      expect(diary.foodWrites).toHaveLength(0);
      await field(page, lt.own.fields.fat).fill('15');
      await expect(page.getByTestId('label-check')).toHaveCount(0);
      await expect(page.getByText(lt.own.warn.title)).toHaveCount(0); // 462 kcal by the macros, 441 kcal printed: close enough
      await page.getByRole('button', { name: lt.own.save }).click();
      await expect(page.getByText(lt.own.statusLabel)).toBeVisible();
      expect(own(diary)[0]).toMatchObject({ fat_g_per100: 15, carbs_g_per100: 74 });
    });

    test('a correct label shows no check notice at all', async ({ page }) => {
      await start(page, '/mano-produktas?nuo=etikete');
      await readLabel(page);
      await expect(field(page, lt.own.fields.kcal)).toHaveValue('60');
      await expect(page.getByTestId('label-check')).toHaveCount(0);
      await expect(page.getByText(lt.own.check.fieldMark)).toHaveCount(0);
      await expect(page.getByRole('checkbox', { name: lt.own.check.confirm })).toHaveCount(0);
    });

    test('dry and prepared on one label: choose one, or save both as separate products', async ({ page }) => {
      const { diary } = await start(page, '/mano-produktas?nuo=etikete', { label: RICE });
      await readLabel(page, { w: 1000, h: 800 });
      await expect(page.getByText(lt.own.variantTitle)).toBeVisible();
      await expectFits(page);
      await shot(page, 'mano-sausas-paruostas', scheme);
      await page.getByRole('button', { name: lt.own.variantBoth }).click();
      await expect(field(page, lt.own.name)).toHaveValue('Ryžiai (sausas)');
      await page.getByRole('button', { name: lt.own.save }).click();
      await expect(field(page, lt.own.name)).toHaveValue('Ryžiai (paruoštas)');
      await page.getByRole('button', { name: lt.own.save }).click();
      await expect(page.getByText(lt.own.statusLabel)).toBeVisible();
      expect(own(diary).map((f) => [f.name, f.form])).toEqual([['Ryžiai (sausas)', 'dry'], ['Ryžiai (paruoštas)', 'prepared']]);
    });

    test('an existing name: offers to update it instead of making a second product', async ({ page }) => {
      const { diary } = await start(page, '/mano-produktas?nuo=ranka');
      await field(page, lt.own.name).fill('Mano sriuba');
      await field(page, lt.own.fields.kcal).fill('45');
      await page.getByRole('button', { name: lt.own.save }).click();
      await expect(page.getByText(lt.own.statusManual)).toBeVisible();
      await page.goto('/mano-produktas?nuo=ranka');
      await field(page, lt.own.name).fill('mano SRIUBA');
      await field(page, lt.own.fields.kcal).fill('50');
      await page.getByRole('button', { name: lt.own.save, exact: true }).click();
      await expect(page.getByText(lt.own.sameTitle)).toBeVisible();
      await expectFits(page);
      await shot(page, 'mano-toks-jau-yra', scheme);
      await page.getByRole('button', { name: lt.own.sameUpdate }).click();
      await expect(page.getByText(lt.own.statusManual)).toBeVisible();
      expect(own(diary)).toHaveLength(1);
      expect(own(diary)[0]).toMatchObject({ kcal_per100: 50 });
    });

    test('delete with "Atšaukti"; old entries stay; own products appear in Įrašyti and search with "Mano"', async ({ page }) => {
      const { diary } = await start(page, '/mano-produktas?nuo=ranka');
      await field(page, lt.own.name).fill('Mano sriuba');
      await field(page, lt.own.fields.kcal).fill('45');
      await page.getByRole('button', { name: lt.own.save }).click();
      await field(page, lt.live.formGramsLabel).fill('300');
      await page.getByRole('button', { name: lt.live.formSubmit }).click();
      await expect(page.getByText(/Mano sriuba/).first()).toBeVisible();
      // Įrašyti: frequent shows it with "Mano"
      await page.goto('/irasyti');
      await expect(page.getByText(lt.own.tag).first()).toBeVisible();
      await page.getByLabel(lt.common.search, { exact: true }).fill('sriub');
      await expect(page.getByText(lt.own.tag).first()).toBeVisible();
      await expectFits(page);
      await shot(page, 'mano-irasyti', scheme);
      // delete from the product page
      await page.getByText('Mano sriuba').first().click();
      await page.getByRole('button', { name: lt.own.deleteButton }).click();
      await expect(page.getByRole('button', { name: lt.common.cancel })).toBeVisible();
      expect(own(diary)[0].deleted_at).not.toBeNull();
      expect(diary.rows[0].deleted_at).toBeNull(); // the old entry is untouched
      await shot(page, 'mano-istrinta', scheme, false);
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect.poll(() => own(diary)[0].deleted_at).toBeNull();
    });

    test('search finds "Varškė" when typed "varske", and words in any order (the fake database does not fold accents, like the real one)', async ({ page }) => {
      await start(page, '/mano-produktas?nuo=ranka');
      await field(page, lt.own.name).fill('Graikiškas jogurtas');
      await field(page, lt.own.fields.kcal).fill('90');
      await page.getByRole('button', { name: lt.own.save }).click();
      await expect(page.getByText(lt.own.statusManual)).toBeVisible();
      await page.goto('/irasyti');
      await page.getByLabel(lt.common.search, { exact: true }).fill('jogurtas graikiskas');
      await expect(page.getByText('Graikiškas jogurtas')).toBeVisible();
      await expect(page.getByText(lt.own.tag).first()).toBeVisible();
    });

    test('"Atgal" right after a label was read asks before dropping the reading', async ({ page }) => {
      await start(page, '/mano-produktas?nuo=etikete');
      await readLabel(page, { w: 1000, h: 800 });
      await expect(field(page, lt.own.fields.kcal)).toHaveValue('60');
      await page.getByRole('button', { name: lt.common.back }).click();
      await expect(page.getByText(lt.own.leaveTitle)).toBeVisible();
      await page.getByRole('button', { name: lt.own.leaveStay }).click();
      await expect(field(page, lt.own.fields.kcal)).toHaveValue('60');
    });

    test('an "Neaišku" entry becomes an own product with the AI guess; the entry stays as it was', async ({ page }) => {
      const diary = diaryBehaviour();
      const { photo } = await start(page, '/', { diary });
      void photo;
      // wait until the sign-in has finished (the session is saved): a reload right after the click could cut the sign-in request off
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      // an unclear entry for today (name + the AI's guess, no product)
      await page.evaluate(() => undefined);
      diary.rows.push({
        id: 'bbbbbbbb-0000-4000-8000-0000000000f1', client_id: 'cccccccc-0000-4000-8000-0000000000f1', batch_id: 'dddddddd-0000-4000-8000-0000000000f1',
        local_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vilnius' }).format(new Date()), meal: 'pietus', name: 'Domašnis padažas', reference_food_id: null, food_id: null,
        confidence: 'unclear', note: null, grams: 40, method: 'photo', ai_model: null, ai_grams_estimate: null, ai_eaten_fraction: null, portion_label: null, portion_count: null,
        kcal: '80', protein_g: '0.4', fat_g: '4', carbs_g: '8', fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null,
      });
      await page.reload();
      await page.getByLabel(`${lt.live.editEntry}: Domašnis padažas`).click();
      await page.getByRole('button', { name: lt.own.entryFromGuess }).click();
      await expect(page.getByText(lt.own.entryGuessNote)).toBeVisible();
      await expect(field(page, lt.own.name)).toHaveValue('Domašnis padažas');
      await expect(field(page, lt.own.fields.kcal)).toHaveValue('200');
      await expect(field(page, lt.own.fields.fiber)).toHaveValue('');
      await expectFits(page);
      await shot(page, 'mano-is-neaisku', scheme);
      await page.getByRole('button', { name: lt.own.save }).click();
      await expect(page.getByText(lt.own.statusGuess)).toBeVisible();
      expect(own(diary)[0]).toMatchObject({ value_origin: 'ai_guess', verification: 'unverified', kcal_per100: 200 });
      expect(diary.rows[0]).toMatchObject({ confidence: 'unclear', food_id: null, name: 'Domašnis padažas' }); // the old entry did not change
    });
  });
}
