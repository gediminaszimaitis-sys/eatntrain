import { expect, test, type Page } from '@playwright/test';

import { addDays, localDate } from '../src/domain/dates';
import { lt } from '../src/i18n/lt';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn, type PhotoBehaviour } from './fake-supabase';
import { minFontSize, shot } from './helpers';

// "Aprašyti tekstu": the published build with a made-up server (also for the photo-log function) and a made-up diary.
test.use({ baseURL: 'http://localhost:8082' });

const CONSENT_KEY = 'eat.photo-consent.v2';
const EGG = FAKE_FOOD_ID(1);
const RICE_COOKED = FAKE_FOOD_ID(8);
const TODAY = localDate(new Date());
const D2 = addDays(TODAY, -2);
const D1 = addDays(TODAY, -1);

const base = { prepared: 'unknown', include_by_default: true, suggested_food_id: null, estimate: null, warning: null, day: null, meal: null };
const answer = (items: unknown[]) => ({ request_id: 'x', model: 'claude-test', mode: 'text', today: TODAY, dropped: 0, items });
const EGGS = { ...base, key: 'i1', name: 'kiaušinis', grams: 100, kind: 'food', match: 'matched', food_id: EGG, candidates: [{ food_id: EGG, name: 'Kiaušinis', state: 'paruoštas / virtas' }], day: D2, meal: 'pusryciai' };
const RICE = { ...base, key: 'i2', name: 'virti ryžiai', grams: 150, kind: 'food', match: 'matched', food_id: RICE_COOKED, candidates: [{ food_id: RICE_COOKED, name: 'Ryžiai, virti', state: 'paruoštas / virtas' }], day: D2, meal: 'pietus' };
const SAUSAGE = { ...base, key: 'i3', name: 'Dešrelė', grams: 60, kind: 'food', match: 'none', food_id: null, candidates: [], estimate: { kcal: 250, protein_g: 12, fat_g: 20, carbs_g: 2 }, day: D1, meal: 'vakariene' };
const SEVERAL = answer([EGGS, RICE, SAUSAGE]);
const TEXT = 'Užvakar pusryčiai: kiaušinis, pietūs: ryžiai. Vakar vakarienei dešrelė.';

const nutrients = (over: Record<string, unknown>) => ({ kj: null, kcal: null, protein_g: null, fat_g: null, carbs_g: null, sugar_g: null, sat_fat_g: null, fiber_g: null, salt_g: null, sodium_mg: null, less_than: [], ...over });
const LABEL = { mode: 'label', request_id: 'x', dropped: 0, label: { name: 'Dešrelė Pienas', brand: 'Pienas', variants: [{ form: 'as_sold', per_100g: nutrients({ kcal: 280, protein_g: 13, fat_g: 24, carbs_g: 1 }), per_100ml: null, per_portion: null, portion_g: null, portion_ml: null }] } };

async function start(page: Page, opts: { consent?: boolean; path?: string; reply?: PhotoBehaviour['reply']; diary?: DiaryBehaviour } = {}) {
  const diary = opts.diary ?? diaryBehaviour();
  const photo = photoBehaviour();
  photo.reply = opts.reply ?? { status: 200, body: SEVERAL };
  if (opts.consent !== false) await page.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, 'yes'); sessionStorage.setItem('seeded', '1'); } }, CONSENT_KEY);
  await fakeSupabase(page, foodsBehaviour(), diary, photo);
  await page.goto(opts.path ?? '/tekstas');
  await signIn(page);
  // the sign-in must be finished before anything reloads the page
  const wait = opts.path === '/' ? { name: lt.day.title, level: 1 } : { name: opts.consent === false ? lt.text.consentTitle : lt.text.startTitle, level: 2 };
  await expect(page.getByRole('heading', wait)).toBeVisible();
  return { diary, photo };
}

async function toReview(page: Page, text = TEXT) {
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

const heading = (iso: string, meal: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  const w = lt.weekdays[d.getUTCDay()];
  return `${w.charAt(0).toUpperCase()}${w.slice(1)}, ${lt.copy.monthsShort[d.getUTCMonth()]} ${d.getUTCDate()} · ${meal}`;
};

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`text log, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('the button is next to "Fotografuoti" on Diena and Įrašyti', async ({ page }) => {
      await start(page, { path: '/' });
      await expect(page.getByRole('button', { name: lt.photo.button })).toBeVisible();
      await expect(page.getByRole('button', { name: lt.text.button })).toBeVisible();
      await shot(page, 'diena-tekstas', scheme, false);
      await page.getByRole('button', { name: lt.text.button }).click();
      await expect(page).toHaveURL(/\/tekstas/);
      await page.goto('/irasyti');
      await page.getByRole('button', { name: lt.text.button }).click();
      await expect(page).toHaveURL(/\/tekstas/);
    });

    test('type a text of several days: groups by day and meal, change a day, log: entries land on the right days', async ({ page }) => {
      const { diary, photo } = await start(page);
      await expect(page.getByLabel(lt.text.label)).toBeVisible();
      await expect(page.getByText(lt.text.counter(0, 1000))).toBeVisible();
      await shot(page, 'tekstas-pradzia', scheme);
      await expectFits(page);
      await toReview(page);
      // the request: only text and the mode, no picture
      expect(photo.requests).toHaveLength(1);
      expect(photo.requests[0].body).toMatchObject({ mode: 'text', text: TEXT });
      expect(photo.requests[0].body.image_base64).toBeUndefined();
      // three groups with their headings
      for (const [iso, meal] of [[D2, lt.meals.pusryciai], [D2, lt.meals.pietus], [D1, lt.meals.vakariene]] as const) {
        await expect(page.getByRole('heading', { name: heading(iso, meal), level: 2 })).toBeVisible();
      }
      await shot(page, 'tekstas-patikrinimas', scheme);
      await expectFits(page);
      // the first group: one day later (the 2 days ago breakfast becomes yesterday's breakfast); the AI's day is only a suggestion
      await page.getByRole('button', { name: lt.text.dayNext }).first().click();
      await expect(page.getByRole('heading', { name: heading(D1, lt.meals.pusryciai), level: 2 })).toBeVisible();
      // the third group's meal: dinner -> snack
      await page.getByRole('radio', { name: lt.meals.uzkandziai }).last().click();
      await expect(page.getByRole('heading', { name: heading(D1, lt.meals.uzkandziai), level: 2 })).toBeVisible();
      await page.getByRole('button', { name: lt.text.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      const rows = diary.rows.map((r) => `${r.local_date} ${r.meal} ${r.name}`).sort();
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatch(new RegExp(`^${D2} pietus Ryžiai`));
      expect(rows[1]).toMatch(new RegExp(`^${D1} pusryciai Kiaušinis`));
      expect(rows[2]).toMatch(new RegExp(`^${D1} uzkandziai Dešrelė`));
      // three days / meals, three log_meal calls, each with its own batch and the same method
      expect(diary.logBodies).toHaveLength(3);
      expect(new Set(diary.logBodies.map((b) => b.p_batch_id)).size).toBe(3);
      expect(new Set(diary.rows.map((r) => r.method))).toEqual(new Set(['claude']));
      // the guess without a product is "Neaišku"
      expect(diary.rows.find((r) => r.name === 'Dešrelė')?.confidence).toBe('unclear');
      await expect(page.getByText(lt.text.logged(3, 3))).toBeVisible();
    });

    test('the open day is used when the text names no day or meal; the notice undoes all groups', async ({ page }) => {
      const body = answer([{ ...EGGS, day: null, meal: null }]);
      const { diary } = await start(page, { reply: { status: 200, body } });
      await toReview(page, 'kiaušinis');
      await expect(page.getByText(lt.text.groupNotSaid)).toBeVisible();
      await page.getByRole('button', { name: lt.text.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      expect(diary.rows).toHaveLength(1);
      expect(diary.rows[0].local_date).toBe(TODAY);
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText(lt.text.undone)).toBeVisible();
      await expect.poll(() => diary.rows.filter((r) => r.deleted_at === null).length).toBe(0);
    });

    test('a failure half way: the groups already written are not written again on retry', async ({ page }) => {
      const { diary } = await start(page);
      let calls = 0;
      // later routes win: the second log_meal call (the second group) fails like a lost connection, once
      await page.route('**/rest/v1/rpc/log_meal', async (route) => {
        calls += 1;
        if (calls === 2) return route.abort('internetdisconnected');
        return route.fallback();
      });
      await toReview(page);
      await page.getByRole('button', { name: lt.text.log, exact: true }).click();
      await expect(page.getByText(lt.photo.offlineTitle).first()).toBeVisible();
      expect(diary.rows).toHaveLength(1); // the first group is in
      await expect(page.getByText(lt.text.loggedCount(1))).toBeVisible();
      await expect(page.getByText(lt.text.partialTitle(1, 3))).toBeVisible();
      await page.getByRole('button', { name: lt.states.retry }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      expect(diary.rows).toHaveLength(3); // no doubles
      expect(new Set(diary.rows.map((r) => r.client_id)).size).toBe(3);
      expect(new Set(diary.rows.map((r) => r.batch_id)).size).toBe(3);
    });

    test('the AI is out of money: a plain message and a manual-entry button (at least 44 px) that opens the manual log', async ({ page }) => {
      await start(page, { reply: { status: 503, body: { error: 'no_credit' } } });
      await page.getByLabel(lt.text.label).fill(TEXT);
      await page.getByRole('button', { name: lt.text.send }).click();
      await expect(page.getByText(lt.photo.noCreditTitle)).toBeVisible();
      await expect(page.getByText(lt.photo.noCreditHint)).toBeVisible();
      const manual = page.getByRole('button', { name: lt.text.manual });
      await expect(manual).toHaveCount(1);
      expect((await manual.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expectFits(page);
      await manual.click();
      await expect(page).toHaveURL(/\/irasyti/);
    });

    test('limit reached, busy and no internet: a clear message, the text stays, retry where it makes sense', async ({ page }) => {
      const { photo } = await start(page, { reply: { status: 429, body: { error: 'day_limit' } } });
      await page.getByLabel(lt.text.label).fill(TEXT);
      await page.getByRole('button', { name: lt.text.send }).click();
      await expect(page.getByText(lt.photo.dayLimitTitle)).toBeVisible();
      await expect(page.getByText(lt.text.dayLimitHint)).toBeVisible();
      await expect(page.getByRole('button', { name: lt.text.send })).toHaveCount(0); // no point in sending again
      await expect(page.getByLabel(lt.text.label)).toHaveValue(TEXT);
      await expect(page.getByRole('button', { name: lt.text.manual })).toBeVisible();
      await shot(page, 'tekstas-riba', scheme);
      await expectFits(page);
      // busy: can be sent again with the SAME request id
      photo.reply = { status: 503, body: { error: 'ai_busy' } };
      await page.getByLabel(lt.text.label).fill(TEXT + ' '); // blanks do not make it another text
      await page.getByRole('button', { name: lt.text.startOver }).click();
      await page.getByLabel(lt.text.label).fill(TEXT);
      await page.getByRole('button', { name: lt.text.send }).click();
      await expect(page.getByText(lt.photo.busyTitle)).toBeVisible();
      photo.reply = 'offline';
      await page.getByRole('button', { name: lt.text.sendAgain }).click();
      await expect(page.getByText(lt.photo.offlineTitle)).toBeVisible();
      await expect(page.getByText(lt.text.offlineHint)).toBeVisible();
      photo.reply = { status: 200, body: SEVERAL };
      await page.getByRole('button', { name: lt.text.sendAgain }).click();
      await expect(page.getByRole('heading', { name: lt.text.reviewTitle })).toBeVisible();
      const ids = photo.requests.map((r) => r.body.request_id);
      expect(ids[ids.length - 1]).toBe(ids[ids.length - 2]);
    });

    test('too long text: counted, refused on the screen, nothing is sent; an answer without food has its own state', async ({ page }) => {
      const { photo } = await start(page, { reply: { status: 200, body: answer([]) } });
      await page.getByLabel(lt.text.label).fill('a'.repeat(1001));
      await expect(page.getByText(lt.text.tooLong(1000)).first()).toBeVisible();
      await expect(page.getByRole('button', { name: lt.text.send })).toBeDisabled();
      expect(photo.requests).toHaveLength(0);
      await page.getByLabel(lt.text.label).fill('nieko');
      await page.getByRole('button', { name: lt.text.send }).click();
      await expect(page.getByText(lt.text.noFoodTitle)).toBeVisible();
      await shot(page, 'tekstas-tuscia', scheme);
      await expectFits(page);
    });

    test('a line without a product: suggestions by name (never picked for the person) and the label button', async ({ page }) => {
      const egg = { ...SAUSAGE, key: 'i1', name: 'kiaušinis', estimate: null, day: null, meal: null };
      const { diary, photo } = await start(page, { reply: { status: 200, body: answer([egg]) } });
      await toReview(page, 'kiaušinis');
      await expect(page.getByText(lt.text.estimateOnly)).toBeVisible();
      await expect(page.getByRole('button', { name: lt.text.labelButton })).toBeVisible();
      // found by name, offered, nothing chosen yet
      await expect(page.getByRole('radio', { name: 'Kiaušinis' })).toBeVisible();
      await expect(page.getByRole('button', { name: lt.text.log, exact: true })).toBeEnabled(); // "Neaišku" can be logged as it is
      await shot(page, 'tekstas-pasiulymai', scheme);
      await expectFits(page);
      await page.getByRole('radio', { name: 'Kiaušinis' }).click();
      await expect(page.getByRole('button', { name: lt.text.labelButton })).toHaveCount(0);
      await page.getByRole('button', { name: lt.text.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      expect(diary.rows[0]).toMatchObject({ name: 'Kiaušinis', reference_food_id: EGG });
      expect(photo.requests).toHaveLength(1);
    });

    test('the label button: photograph the label, the saved product comes back to the line, everything else is kept', async ({ page }) => {
      const { diary, photo } = await start(page);
      await toReview(page);
      // a change in another group first: it must survive the trip
      await page.getByRole('button', { name: lt.text.dayNext }).first().click();
      await page.getByRole('button', { name: lt.text.labelButton }).click();
      await expect(page).toHaveURL(/\/mano-produktas/);
      photo.reply = { status: 200, body: LABEL };
      const buffer = await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 800; c.height = 600;
        const g = c.getContext('2d')!;
        g.fillStyle = '#eeeeee'; g.fillRect(0, 0, 800, 600);
        return c.toDataURL('image/jpeg', 0.9).split(',')[1];
      });
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: lt.own.labelGallery }).click()]);
      await chooser.setFiles({ name: 'etikete.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(buffer, 'base64') });
      await page.getByRole('button', { name: lt.photo.send }).click();
      await page.getByRole('button', { name: lt.own.save }).click();
      // back in the review: the line uses the new own product, the changed day is still changed
      await expect(page.getByRole('heading', { name: lt.text.reviewTitle })).toBeVisible();
      await expect(page.getByText('Dešrelė Pienas').first()).toBeVisible();
      await expect(page.getByRole('button', { name: lt.text.labelButton })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: heading(D1, lt.meals.pusryciai), level: 2 })).toBeVisible();
      await page.getByRole('button', { name: lt.text.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      const sausage = diary.rows.find((r) => String(r.name).startsWith('Dešrelė'));
      expect(sausage).toBeTruthy();
      expect(sausage?.food_id).toBeTruthy(); // the own product, not a name only
      expect(sausage?.confidence).toBe('estimated');
    });

    test('back from the review keeps the text; the same text is not sent again', async ({ page }) => {
      const { photo } = await start(page);
      await toReview(page);
      await page.getByRole('button', { name: lt.photo.back }).click();
      await expect(page.getByLabel(lt.text.label)).toHaveValue(TEXT);
      await page.getByRole('button', { name: lt.text.backToReview }).click();
      await expect(page.getByRole('heading', { name: lt.text.reviewTitle })).toBeVisible();
      expect(photo.requests).toHaveLength(1);
    });

    test('a new "Aprašyti tekstu" is empty: not the earlier text or result, also after a successful log', async ({ page }) => {
      const { diary } = await start(page, { path: '/' });
      await page.getByRole('button', { name: lt.text.button }).click();
      await toReview(page);
      // leave without logging (Diena), open again: empty, no review, no "back to review"
      await page.goto('/');
      await page.getByRole('button', { name: lt.text.button }).click();
      await expect(page.getByLabel(lt.text.label)).toHaveValue('');
      await expect(page.getByRole('button', { name: lt.text.backToReview })).toHaveCount(0);
      // a successful log, then a new open is empty again
      await toReview(page);
      await page.getByRole('button', { name: lt.text.log, exact: true }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      expect(diary.rows.length).toBeGreaterThan(0);
      await page.getByRole('button', { name: lt.text.button }).click();
      await expect(page.getByLabel(lt.text.label)).toHaveValue('');
      await expect(page.getByRole('button', { name: lt.text.backToReview })).toHaveCount(0);
    });

    test('the first time it asks for consent; refusing sends nothing', async ({ page }) => {
      const { photo } = await start(page, { consent: false });
      await expect(page.getByRole('heading', { name: lt.text.consentTitle })).toBeVisible();
      await expect(page.getByLabel(lt.text.label)).toHaveCount(0);
      await shot(page, 'tekstas-sutikimas', scheme);
      await expectFits(page);
      await page.getByRole('button', { name: lt.photo.consentNo }).click();
      await expect(page).not.toHaveURL(/\/tekstas/);
      expect(photo.requests).toHaveLength(0);
    });
  });
}
