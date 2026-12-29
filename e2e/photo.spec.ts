import { expect, test, type Page } from '@playwright/test';

import { jpegMetadata } from '../src/domain/photo-image';
import { lt } from '../src/i18n/lt';
import { diaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn, type PhotoBehaviour } from './fake-supabase';
import { minFontSize, shot } from './helpers';

// "Fotografuoti": the published build with a made-up server (also for the photo function) and a made-up diary.
test.use({ baseURL: 'http://localhost:8082' });

const CONSENT_KEY = 'eat.photo-consent.v2';
const EGG = FAKE_FOOD_ID(1);
const RICE_DRY = FAKE_FOOD_ID(7);
const RICE_COOKED = FAKE_FOOD_ID(8);
const OIL = FAKE_FOOD_ID(9);

const base = { prepared: 'unknown', include_by_default: true, suggested_food_id: null, estimate: null, warning: null };
const ANSWER = {
  request_id: 'x',
  model: 'claude-test',
  dropped: 0,
  items: [
    { ...base, key: 'i1', name: 'kiaušinis', grams: 100, kind: 'food', match: 'matched', food_id: EGG, candidates: [{ food_id: EGG, name: 'Kiaušinis', state: 'paruoštas / virtas' }] },
    {
      ...base, key: 'i2', name: 'virti ryžiai', grams: 180, kind: 'food', prepared: 'cooked', match: 'choose', food_id: null, warning: 'state_mismatch',
      candidates: [{ food_id: RICE_DRY, name: 'Ryžiai, sausi', state: 'žalias / sausas' }, { food_id: RICE_COOKED, name: 'Ryžiai, virti', state: 'paruoštas / virtas' }],
    },
    { ...base, key: 'i3', name: 'padažas', grams: 40, kind: 'food', match: 'none', food_id: null, candidates: [], estimate: { kcal: 200, protein_g: 1, fat_g: 10, carbs_g: 20 } },
    { ...base, key: 'i4', name: 'aliejus', grams: 10, kind: 'hidden_fat', include_by_default: false, match: 'matched', food_id: OIL, candidates: [{ food_id: OIL, name: 'Rapsų aliejus', state: '' }] },
  ],
};

// ── test photos ─────────────────────────────────────────────────────────────────────────────────────────────────
/** A real JPEG of the given size, drawn by the browser (so it is not a made-up byte string). */
async function makeJpeg(page: Page, width: number, height: number): Promise<Buffer> {
  const b64 = await page.evaluate(([w, h]) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    g.fillStyle = '#c0803a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#2a6f3b'; g.fillRect(0, 0, w / 2, h / 4); // the top-left corner is green: shows the rotation
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  }, [width, height] as const);
  return Buffer.from(b64, 'base64');
}

/** Puts an EXIF block (orientation + a GPS place) right after the JPEG start, the way a phone camera does. */
function withExif(jpeg: Buffer, orientation: number): Buffer {
  const tiff = Buffer.alloc(8 + 2 + 12 * 2 + 4 + 2 + 12 + 4);
  let o = 0;
  tiff.write('MM', o); o += 2; tiff.writeUInt16BE(42, o); o += 2; tiff.writeUInt32BE(8, o); o += 4;
  tiff.writeUInt16BE(2, o); o += 2; // IFD0: two entries
  tiff.writeUInt16BE(0x0112, o); tiff.writeUInt16BE(3, o + 2); tiff.writeUInt32BE(1, o + 4); tiff.writeUInt16BE(orientation, o + 8); o += 12; // orientation
  tiff.writeUInt16BE(0x8825, o); tiff.writeUInt16BE(4, o + 2); tiff.writeUInt32BE(1, o + 4); tiff.writeUInt32BE(8 + 2 + 24 + 4, o + 8); o += 12; // GPS pointer
  tiff.writeUInt32BE(0, o); o += 4;
  tiff.writeUInt16BE(1, o); o += 2; // GPS IFD: one entry, "N"
  tiff.writeUInt16BE(0x0001, o); tiff.writeUInt16BE(2, o + 2); tiff.writeUInt32BE(2, o + 4); tiff.write('N\0', o + 8, 'latin1');
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0); head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, payload, jpeg.subarray(2)]);
}

/** Width and height from the JPEG's "start of frame" block. */
function jpegSize(b: Buffer): { width: number; height: number } {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i += 1; continue; }
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error('no frame header');
}

/** What may identify a person or a place: everything the picture can carry except the browser's own standard colour profile. */
const personalData = (b: Buffer) => jpegMetadata(b).filter((m) => m !== 'icc');

const sentJpeg = (photo: PhotoBehaviour, n = 0) => Buffer.from(photo.requests[n].body.image_base64, 'base64');

// ── helpers ─────────────────────────────────────────────────────────────────────────────────────────────────────
async function start(page: Page, opts: { consent?: boolean; path?: string } = {}) {
  const diary = diaryBehaviour();
  const photo = photoBehaviour();
  photo.reply = { status: 200, body: ANSWER };
  if (opts.consent !== false) await page.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, 'yes'); sessionStorage.setItem('seeded', '1'); } }, CONSENT_KEY);
  await fakeSupabase(page, foodsBehaviour(), diary, photo);
  await page.goto(opts.path ?? '/foto');
  await signIn(page);
  return { diary, photo };
}

async function pick(page: Page, source: 'take' | 'gallery', file: { name: string; mimeType: string; buffer: Buffer }) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: lt.photo[source] }).click()]);
  await chooser.setFiles(file);
  return chooser;
}

const jpegFile = (buffer: Buffer) => ({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer });

/** Photo chosen and sent; waits for the review. */
async function toReview(page: Page) {
  await pick(page, 'gallery', jpegFile(await makeJpeg(page, 640, 480)));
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
  expect(bad, `small controls:\n${bad.join('\n')}`).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`photo, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('the "Fotografuoti" button is clearly visible on Diena and Įrašyti', async ({ page }) => {
      await start(page, { path: '/' });
      const onDay = page.getByRole('button', { name: lt.photo.button });
      await expect(onDay).toBeVisible();
      await shot(page, 'diena-fotografuoti', scheme, false);
      await onDay.click();
      await expect(page).toHaveURL(/\/foto/);
      await page.goBack();
      await page.goto('/irasyti');
      const onLog = page.getByRole('button', { name: lt.photo.button });
      await expect(onLog).toBeVisible();
      await shot(page, 'irasyti-fotografuoti', scheme, false);
      await onLog.click();
      await expect(page).toHaveURL(/\/foto/);
    });

    test('the first time it asks for consent; refusing sends nothing; agreeing is remembered', async ({ page }) => {
      const { photo } = await start(page, { consent: false });
      await expect(page.getByRole('heading', { name: lt.photo.consentTitle })).toBeVisible();
      await expect(page.getByText(/Anthropic/).first()).toBeVisible();
      await expect(page.getByRole('button', { name: lt.photo.take })).toHaveCount(0); // nothing to send with before agreeing
      await shot(page, 'foto-sutikimas', scheme);
      await expectFits(page);
      await page.getByRole('button', { name: lt.photo.consentNo }).click();
      await expect(page).not.toHaveURL(/\/foto/);
      expect(photo.requests).toHaveLength(0);
      expect(await page.evaluate((k) => localStorage.getItem(k), CONSENT_KEY)).toBeNull();
      // asked again; agreeing opens the start and is remembered
      await page.goto('/foto');
      await page.getByRole('button', { name: lt.photo.consentYes }).click();
      await expect(page.getByRole('button', { name: lt.photo.take })).toBeVisible();
      await page.reload();
      await expect(page.getByRole('button', { name: lt.photo.take })).toBeVisible();
      await expect(page.getByRole('heading', { name: lt.photo.consentTitle })).toHaveCount(0);
    });

    test('camera and gallery both work; the note is optional and goes with the photo', async ({ page }) => {
      const { photo } = await start(page);
      await expect(page.getByLabel(lt.photo.noteLabel)).toBeVisible();
      await shot(page, 'foto-pradzia', scheme);
      await expectFits(page);
      const camera = await pick(page, 'take', jpegFile(await makeJpeg(page, 400, 300)));
      expect(await camera.element().getAttribute('capture')).toBe('environment');
      await expect(page.getByRole('button', { name: lt.photo.send })).toBeVisible();
      await page.getByRole('button', { name: lt.photo.otherPhoto }).click();
      const gallery = await pick(page, 'gallery', jpegFile(await makeJpeg(page, 400, 300)));
      expect(await gallery.element().getAttribute('capture')).toBeNull();
      await page.getByRole('button', { name: lt.photo.send }).click(); // no note at all
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
      expect(photo.requests).toHaveLength(1);
      expect(photo.requests[0].body.note ?? null).toBeNull();
      expect(photo.requests[0].auth).toMatch(/^Bearer /);
      // and with a note
      await page.getByRole('button', { name: lt.photo.back }).click();
      await page.getByLabel(lt.photo.noteLabel).fill('ryžiai virti');
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
      expect(photo.requests[1].body.note).toBe('ryžiai virti');
    });

    test('before sending: EXIF and the place are removed, the photo is turned upright and made smaller', async ({ page }) => {
      const { photo } = await start(page);
      // a phone photo lying on its side: 800×400 with "rotate 90°" in the EXIF, plus a GPS place
      const raw = withExif(await makeJpeg(page, 800, 400), 6);
      expect(jpegMetadata(raw).length, 'the test photo must really carry EXIF').toBeGreaterThan(0);
      await pick(page, 'gallery', jpegFile(raw));
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
      const sent = sentJpeg(photo);
      expect(personalData(sent)).toEqual([]);
      expect(sent.includes(Buffer.from('Exif'))).toBe(false);
      expect(photo.requests[0].body.media_type).toBe('image/jpeg');
      expect(jpegSize(sent)).toEqual({ width: 400, height: 800 }); // upright: the pixels themselves are turned
      await page.getByRole('button', { name: lt.photo.back }).click();
      await page.getByRole('button', { name: lt.photo.otherPhoto }).click();
      // a big photo (12 MP like a phone's): shrunk, still without EXIF
      await pick(page, 'gallery', jpegFile(withExif(await makeJpeg(page, 4032, 3024), 1)));
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
      const big = sentJpeg(photo, 1);
      const size = jpegSize(big);
      expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(1280);
      expect(size.width / size.height).toBeCloseTo(4032 / 3024, 1);
      expect(big.length).toBeLessThanOrEqual(1.7 * 1024 * 1024);
      expect(personalData(big)).toEqual([]);
    });

    test('a file the browser cannot open (e.g. HEIC) gets a plain message and nothing is sent', async ({ page }) => {
      const { photo } = await start(page);
      await pick(page, 'gallery', { name: 'IMG_0002.HEIC', mimeType: 'image/heic', buffer: Buffer.from('not a picture that this browser can read') });
      await expect(page.getByText(lt.photo.prepareUnreadable)).toBeVisible();
      await shot(page, 'foto-nepavyko-atidaryti', scheme);
      expect(photo.requests).toHaveLength(0);
      await expect(page.getByRole('button', { name: lt.photo.manual })).toBeVisible();
    });

    test('waiting shows progress and "Atšaukti"; the photo and the note stay; sending again is possible', async ({ page }) => {
      const { photo } = await start(page);
      photo.delayMs = 4000;
      await page.getByLabel(lt.photo.noteLabel).fill('be cukraus');
      await pick(page, 'gallery', jpegFile(await makeJpeg(page, 640, 480)));
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByText(lt.photo.sending).first()).toBeVisible();
      await expect(page.getByRole('progressbar')).toBeVisible();
      await shot(page, 'foto-laukiama', scheme);
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText(lt.photo.cancelled)).toBeVisible();
      await expect(page.getByLabel(lt.photo.previewLabel)).toBeVisible();
      await expect(page.getByLabel(lt.photo.noteLabel)).toHaveValue('be cukraus');
      await expect(page.getByRole('button', { name: lt.photo.manual })).toBeVisible();
      photo.delayMs = 0;
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
    });

    test('a broken connection keeps photo and note; "Bandyti dar kartą" uses the same request id; a new photo gets a new one', async ({ page }) => {
      const { photo } = await start(page);
      await page.getByLabel(lt.photo.noteLabel).fill('virti');
      await pick(page, 'gallery', jpegFile(await makeJpeg(page, 640, 480)));
      photo.reply = 'offline';
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByText(lt.photo.offlineTitle)).toBeVisible();
      await expect(page.getByLabel(lt.photo.previewLabel)).toBeVisible();
      await expect(page.getByLabel(lt.photo.noteLabel)).toHaveValue('virti');
      await shot(page, 'foto-nera-rysio', scheme);
      await page.getByRole('button', { name: lt.photo.sendAgain }).click();
      await expect(page.getByText(lt.photo.offlineTitle)).toBeVisible();
      photo.reply = { status: 200, body: ANSWER };
      await page.getByRole('button', { name: lt.photo.sendAgain }).click();
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
      expect(photo.requests).toHaveLength(3);
      const ids = photo.requests.map((r) => r.body.request_id);
      expect(new Set(ids).size).toBe(1);
      expect(photo.requests[2].body.note).toBe('virti');
      // a new photo: a new id
      await page.getByRole('button', { name: lt.photo.back }).click();
      await page.getByRole('button', { name: lt.photo.otherPhoto }).click();
      await pick(page, 'gallery', jpegFile(await makeJpeg(page, 500, 500)));
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
      expect(photo.requests[3].body.request_id).not.toBe(ids[0]);
    });

    test('the review: grams, kcal and a tag per product; hidden fats apart; totals; a "choose" row does not block logging and can be removed', async ({ page }) => {
      const { diary } = await start(page);
      await toReview(page);
      await expectFits(page);
      await shot(page, 'foto-perziura', scheme);
      // the egg: 100 g × 155 kcal per 100 g, computed by EAT from the table
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`)).toHaveValue('100');
      await expect(page.getByText(/155\skcal/).first()).toBeVisible();
      await expect(page.getByText(lt.status.estimated, { exact: true }).first()).toBeVisible();
      // nothing is chosen beforehand; the question and the plain warning are shown
      await expect(page.getByText(lt.photo.chooseQuestion('virti ryžiai'))).toBeVisible();
      await expect(page.getByRole('radiogroup', { name: lt.photo.chooseQuestion('virti ryžiai') }).getByRole('radio', { checked: true })).toHaveCount(0);
      await expect(page.getByText(/Lėkštėje atrodo: virti ryžiai/)).toBeVisible();
      // the sauce has no product: only the AI's guess, tagged "Neaišku"
      await expect(page.getByText(lt.status.unclear, { exact: true }).first()).toBeVisible();
      // hidden fats are separate and not in the meal
      await expect(page.getByText(lt.photo.hiddenTitle)).toBeVisible();
      // "Pridėti" does not wait for the unchosen row: it is said what happens to it (a warned suggestion goes in without a product)
      const log = page.getByRole('button', { name: lt.photo.log, exact: true });
      await expect(log).toBeEnabled();
      await expect(page.getByText(lt.photo.blockedChoice(1))).toHaveCount(0);
      await expect(page.getByText(lt.photo.fastUnclear(1))).toBeVisible();
      expect(diary.logCalls).toBe(0);
      // the row can still be removed
      await page.getByRole('button', { name: lt.photo.removeAria('virti ryžiai') }).click();
      await expect(log).toBeEnabled();
      await expect(page.getByText(lt.photo.fastUnclear(1))).toHaveCount(0);
    });

    test('the answer to log_meal is lost: "Atgal" and sending again keeps the same ids, so the meal is logged once', async ({ page }) => {
      const { diary, photo } = await start(page);
      await toReview(page);
      await page.getByRole('button', { name: lt.photo.removeAria('virti ryžiai') }).click();
      diary.loseNextReply = true;
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page.getByText(lt.photo.offlineTitle)).toBeVisible();
      expect(diary.rows).toHaveLength(2); // it was written, only the answer was lost
      await page.getByRole('button', { name: lt.photo.back }).click();
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
      await expect(page.getByText(lt.photo.chooseQuestion('virti ryžiai'))).toHaveCount(0); // the removed line is still removed
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page).not.toHaveURL(/\/foto/);
      expect(diary.logCalls).toBe(2);
      const [a, b] = diary.logBodies as { p_batch_id: string; p_items: { client_id: string }[] }[];
      expect(b.p_batch_id).toBe(a.p_batch_id);
      expect(b.p_items.map((i) => i.client_id)).toEqual(a.p_items.map((i) => i.client_id));
      expect(diary.rows).toHaveLength(2); // one meal, not two
      expect(photo.requests).toHaveLength(1); // the photo was not asked about again
    });

    test('corrections survive "Atgal"; "Grįžti į peržiūrą" does not ask the AI again', async ({ page }) => {
      const { photo } = await start(page);
      await toReview(page);
      await page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`).fill('150');
      await page.getByRole('button', { name: lt.photo.back }).click();
      await shot(page, 'foto-grizti-i-perziura', scheme);
      await page.getByRole('button', { name: lt.photo.backToReview }).click();
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`)).toHaveValue('150');
      expect(photo.requests).toHaveLength(1);
    });

    test('a changed note is a new request id (after a warning that corrections go); an unchanged note after a connection error keeps the id', async ({ page }) => {
      const { photo } = await start(page);
      await page.getByLabel(lt.photo.noteLabel).fill('pirma');
      await pick(page, 'gallery', jpegFile(await makeJpeg(page, 640, 480)));
      // connection error, same note: same id
      photo.reply = 'offline';
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByText(lt.photo.offlineTitle)).toBeVisible();
      photo.reply = { status: 200, body: ANSWER };
      await page.getByRole('button', { name: lt.photo.sendAgain }).click();
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
      expect(photo.requests[1].body.request_id).toBe(photo.requests[0].body.request_id);
      // a correction, back, another note: first a warning, nothing is sent yet
      await page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`).fill('150');
      await page.getByRole('button', { name: lt.photo.back }).click();
      await page.getByLabel(lt.photo.noteLabel).fill('antra');
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByText(lt.photo.noteChangedTitle)).toBeVisible();
      await shot(page, 'foto-pastaba-pakeista', scheme);
      expect(photo.requests).toHaveLength(2);
      // keeping the old note brings it back and the review is still there
      await page.getByRole('button', { name: lt.photo.noteChangedKeep }).click();
      await expect(page.getByLabel(lt.photo.noteLabel)).toHaveValue('pirma');
      await page.getByRole('button', { name: lt.photo.backToReview }).click();
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`)).toHaveValue('150');
      // sending with the new note: a NEW id, the corrections are gone
      await page.getByRole('button', { name: lt.photo.back }).click();
      await page.getByLabel(lt.photo.noteLabel).fill('antra');
      await page.getByRole('button', { name: lt.photo.send }).click();
      await page.getByRole('button', { name: lt.photo.noteChangedSend }).click();
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
      expect(photo.requests).toHaveLength(3);
      expect(photo.requests[2].body.request_id).not.toBe(photo.requests[0].body.request_id);
      expect(photo.requests[2].body.note).toBe('antra');
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`)).toHaveValue('100');
    });

    test('a changed note without corrections needs no warning: just a new request id', async ({ page }) => {
      const { photo } = await start(page);
      await toReview(page);
      await page.getByRole('button', { name: lt.photo.back }).click();
      await page.getByLabel(lt.photo.noteLabel).fill('nauja pastaba');
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
      expect(photo.requests).toHaveLength(2);
      expect(photo.requests[1].body.request_id).not.toBe(photo.requests[0].body.request_id);
    });

    test('both a raw and a cooked variant: the instruction is shown, the suggested one is first with "Siūloma", none is chosen', async ({ page }) => {
      const { photo } = await start(page);
      photo.reply = { status: 200, body: { ...ANSWER, items: ANSWER.items.map((i) => (i.key === 'i2' ? { ...i, suggested_food_id: RICE_COOKED } : i)) } };
      await toReview(page);
      await expect(page.getByText('Patikrinkite: pasirinkite virtą ar sausą variantą')).toBeVisible();
      const group = page.getByRole('radiogroup', { name: lt.photo.chooseQuestion('virti ryžiai') });
      await expect(group.getByRole('radio').first()).toHaveAccessibleName(/Ryžiai, virti.*Siūloma/);
      await expect(group.getByRole('radio', { checked: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: lt.photo.log, exact: true })).toBeEnabled(); // the unchosen row does not stop "Pridėti"
      await shot(page, 'foto-siuloma', scheme);
    });

    test('"Kiek suvalgiau": shares scale the AI lines, repeating one changes nothing, typed grams are what was eaten, the share is saved next to the AI estimate', async ({ page }) => {
      const { diary } = await start(page);
      await toReview(page);
      await page.getByRole('button', { name: lt.photo.removeAria('virti ryžiai') }).click();
      const egg = page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`);
      const half = page.getByRole('radio', { name: '½' });
      await expect(page.getByRole('radio', { name: lt.photo.fractionLabel[1] })).toBeChecked();
      await half.click();
      await half.click(); // again: nothing changes
      await expect(egg).toHaveValue('50');
      await expect(page.getByLabel(`${lt.photo.lineGrams}: padažas`)).toHaveValue('20');
      await shot(page, 'foto-kiek-suvalgiau', scheme);
      await expectFits(page);
      await egg.fill('60'); // 60 g eaten at 1/2: the whole portion was 120 g
      await page.getByRole('radio', { name: lt.photo.fractionLabel[1] }).click();
      await expect(egg).toHaveValue('120');
      await page.getByRole('radio', { name: '¼' }).click();
      await expect(egg).toHaveValue('30');
      await half.click();
      await expect(egg).toHaveValue('60');
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page).not.toHaveURL(/\/foto/);
      expect(diary.rows.find((r) => r.name === 'Kiaušinis')).toMatchObject({ grams: 60, ai_grams_estimate: 100, ai_eaten_fraction: 0.5 });
      expect(diary.rows.find((r) => r.name === 'padažas')).toMatchObject({ grams: 20, ai_grams_estimate: 40, ai_eaten_fraction: 0.5 });
    });

    test('"Viskas" is saved as share 1; a product added by hand has no share; weighed lines keep their grams and say so', async ({ page }) => {
      const { diary } = await start(page);
      await toReview(page);
      await page.getByRole('button', { name: lt.photo.removeAria('virti ryžiai') }).click();
      await page.getByRole('button', { name: lt.photo.addFood }).click();
      await page.getByLabel(lt.photo.searchLabel).fill('krevet');
      await page.getByRole('button', { name: 'Krevetės, virtos' }).click();
      await page.getByLabel(new RegExp(`${lt.photo.lineGrams}: Krevetės`)).fill('90');
      await page.getByRole('button', { name: lt.photo.check }).first().click(); // the egg
      await page.getByRole('checkbox', { name: lt.photo.checkWeighed }).click();
      await page.getByLabel(`${lt.photo.checkGrams}: kiaušinis`).fill('95');
      await page.getByRole('radio', { name: '½' }).click();
      await expect(page.getByText(lt.photo.fractionWeighed)).toBeVisible();
      await expect(page.getByLabel(new RegExp(`${lt.photo.lineGrams}: Krevetės`))).toHaveValue('90'); // by hand: not scaled
      await page.getByRole('radio', { name: lt.photo.fractionLabel[1] }).click();
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page).not.toHaveURL(/\/foto/);
      expect(diary.rows.find((r) => r.name === 'Kiaušinis')).toMatchObject({ grams: 95, ai_grams_estimate: 100, ai_eaten_fraction: 1 });
      expect(diary.rows.find((r) => r.name === 'Krevetės, virtos')).toMatchObject({ grams: 90, ai_grams_estimate: null, ai_eaten_fraction: null });
    });

    test('logs the whole meal with ONE log_meal and one batch id; AI grams are kept; double click = one entry; "Atšaukti" takes back all', async ({ page }) => {
      const { diary } = await start(page);
      await toReview(page);
      await page.getByRole('radio', { name: lt.photo.candidateLabel('Ryžiai, virti', 'paruoštas / virtas') }).click();
      await page.getByLabel(`${lt.photo.lineGrams}: virti ryžiai`).fill('200'); // changed by eye: the AI's 180 is kept
      await page.getByRole('button', { name: lt.photo.addAria('aliejus') }).click(); // the hidden fat is added on purpose
      await shot(page, 'foto-prie-iraso', scheme);
      const log = page.getByRole('button', { name: lt.photo.log, exact: true });
      await log.dblclick();
      await expect(page.getByText(new RegExp(lt.photo.logged(4, 'Pietūs', 'šiandien').slice(2, 14)))).toBeVisible();
      expect(diary.logCalls).toBe(1);
      const b = diary.logBodies[0] as { p_batch_id: string; p_method: string; p_ai_model: string; p_items: Record<string, unknown>[] };
      expect(b.p_method).toBe('photo');
      expect(b.p_ai_model).toBe('claude-test');
      expect(b.p_batch_id).toBeTruthy();
      expect(b.p_items).toHaveLength(4);
      expect(diary.rows).toHaveLength(4);
      expect(new Set(diary.rows.map((r) => r.batch_id)).size).toBe(1);
      const byName = (n: string) => diary.rows.find((r) => r.name === n)!;
      expect(byName('Kiaušinis')).toMatchObject({ grams: 100, ai_grams_estimate: 100 });
      expect(byName('Ryžiai, virti')).toMatchObject({ grams: 200, ai_grams_estimate: 180 });
      expect(byName('padažas')).toMatchObject({ reference_food_id: null, confidence: 'unclear', grams: 40, ai_grams_estimate: 40 });
      expect(byName('Rapsų aliejus')).toMatchObject({ ai_grams_estimate: 10 });
      // back on the day: the entries are there, and one "Atšaukti" removes them all
      await expect(page.getByText('Kiaušinis').first()).toBeVisible();
      await shot(page, 'foto-irasyta', scheme, false);
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText(lt.photo.undone)).toBeVisible();
      await expect.poll(() => diary.rows.filter((r) => r.deleted_at === null).length).toBe(0);
      // the whole meal in ONE update by batch id, not one request per row
      expect(diary.patches).toHaveLength(1);
      expect(diary.patches[0]).toContain('batch_id=eq.');
    });

    test('a failed log keeps the corrections; the retry is the same batch and the same entries', async ({ page }) => {
      const { diary } = await start(page);
      await toReview(page);
      await page.getByRole('button', { name: lt.photo.removeAria('virti ryžiai') }).click();
      await page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`).fill('120');
      diary.failNextLog = true;
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page.getByText(lt.photo.offlineTitle)).toBeVisible();
      await shot(page, 'foto-irasymas-nepavyko', scheme);
      await expect(page.getByLabel(`${lt.photo.lineGrams}: kiaušinis`)).toHaveValue('120');
      await page.getByRole('button', { name: lt.states.retry }).click();
      await expect(page).not.toHaveURL(/\/foto/);
      expect(diary.logCalls).toBe(2);
      const [a, b] = diary.logBodies as { p_batch_id: string; p_items: { client_id: string }[] }[];
      expect(b.p_batch_id).toBe(a.p_batch_id);
      expect(b.p_items.map((i) => i.client_id)).toEqual(a.p_items.map((i) => i.client_id));
      expect(diary.rows).toHaveLength(2);
    });

    test('changing a product through the search drops the old AI values; a missing product can be added; a line can be removed', async ({ page }) => {
      const { diary } = await start(page);
      await toReview(page);
      // the sauce had only an AI guess (80 kcal); choosing a product replaces it with table values
      await expect(page.getByText(/\(AI spėjimas\)/).first()).toBeVisible();
      // the lines that offer a search: the egg ("Keisti produktą"), the rice and the sauce ("Ieškoti kito produkto")
      const searchButtons = page.getByRole('button', { name: new RegExp(`^(${lt.photo.changeFood}|${lt.photo.searchOther})$`) });
      await expect(searchButtons).toHaveCount(3);
      await searchButtons.nth(2).click(); // the sauce
      await page.getByLabel(lt.photo.searchLabel).fill('baltymas');
      await page.getByRole('button', { name: 'Kiaušinio baltymas' }).click();
      await expect(page.getByText(/\(AI spėjimas\)/)).toHaveCount(0);
      // a missing product is added from the search
      await page.getByRole('button', { name: lt.photo.addFood }).click();
      await page.getByLabel(lt.photo.searchLabel).fill('krevet');
      await page.getByRole('button', { name: 'Krevetės, virtos' }).click();
      await expect(page.getByLabel(new RegExp(`${lt.photo.lineGrams}: Krevetės`))).toBeVisible();
      await page.getByRole('button', { name: lt.photo.removeAria('virti ryžiai') }).click();
      await expect(page.getByText(lt.photo.chooseQuestion('virti ryžiai'))).toHaveCount(0);
      await shot(page, 'foto-keitimas', scheme);
      await page.getByLabel(new RegExp(`${lt.photo.lineGrams}: Krevetės`)).fill('90');
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page).not.toHaveURL(/\/foto/);
      const names = diary.rows.map((r) => r.name);
      expect(names).toEqual(expect.arrayContaining(['Kiaušinis', 'Kiaušinio baltymas', 'Krevetės, virtos']));
      expect(diary.rows.find((r) => r.name === 'Kiaušinio baltymas')!.confidence).not.toBe('unclear'); // now a table product
    });

    test('"Patikrinta" only with the product confirmed, "Pasvėriau" and grams; otherwise "Įvertinta"', async ({ page }) => {
      const { diary } = await start(page);
      await toReview(page);
      await page.getByRole('button', { name: lt.photo.removeAria('virti ryžiai') }).click();
      await page.getByRole('button', { name: lt.photo.check }).first().click();
      await page.getByRole('checkbox', { name: lt.photo.checkWeighed }).click();
      await page.getByLabel(`${lt.photo.checkGrams}: kiaušinis`).fill('95');
      await expect(page.getByText(lt.status.verified, { exact: true })).toHaveCount(0); // the product itself is not confirmed yet
      await page.getByRole('checkbox', { name: lt.photo.checkProduct }).click();
      await expect(page.getByText(lt.status.verified, { exact: true }).first()).toBeVisible();
      await shot(page, 'foto-patikrinta', scheme);
      await page.getByRole('button', { name: lt.photo.log, exact: true }).click();
      await expect(page).not.toHaveURL(/\/foto/);
      expect(diary.rows.find((r) => r.name === 'Kiaušinis')).toMatchObject({ confidence: 'verified', grams: 95, ai_grams_estimate: 100 });
      expect(diary.rows.find((r) => r.name === 'padažas')).toMatchObject({ confidence: 'unclear' });
    });

    const states: { name: string; status: number; body: unknown; title: string; shot: string }[] = [
      { name: 'AI not enabled', status: 503, body: { error: 'ai_not_configured' }, title: lt.photo.notConfiguredTitle, shot: 'foto-ai-neijungtas' },
      { name: 'credit ran out', status: 503, body: { error: 'no_credit' }, title: lt.photo.noCreditTitle, shot: 'foto-nera-kreditu' },
      { name: 'day limit', status: 429, body: { error: 'day_limit' }, title: lt.photo.dayLimitTitle, shot: 'foto-dienos-riba' },
      { name: 'month limit', status: 429, body: { error: 'month_limit' }, title: lt.photo.monthLimitTitle, shot: 'foto-menesio-riba' },
      { name: 'took too long', status: 504, body: { error: 'timeout' }, title: lt.photo.timeoutTitle, shot: 'foto-per-ilgai' },
    ];
    for (const s of states) {
      test(`state: ${s.name} – a plain message and manual logging stays possible`, async ({ page }) => {
        const { photo } = await start(page);
        photo.reply = { status: s.status, body: s.body };
        await pick(page, 'gallery', jpegFile(await makeJpeg(page, 400, 300)));
        await page.getByRole('button', { name: lt.photo.send }).click();
        await expect(page.getByText(s.title)).toBeVisible();
        await expectFits(page);
        await shot(page, s.shot, scheme);
        const manual = page.getByRole('button', { name: lt.photo.manual });
        await expect(manual).toHaveCount(1);
        expect((await manual.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await manual.click();
        await expect(page).toHaveURL(/\/irasyti/);
      });
    }

    test('state: food not recognised', async ({ page }) => {
      const { photo } = await start(page);
      photo.reply = { status: 200, body: { request_id: 'x', model: 'claude-test', items: [], dropped: 0 } };
      await pick(page, 'gallery', jpegFile(await makeJpeg(page, 400, 300)));
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByText(lt.photo.noFoodTitle)).toBeVisible();
      await shot(page, 'foto-neatpazinta', scheme);
      await page.getByRole('button', { name: lt.photo.manual }).first().click();
      await expect(page).toHaveURL(/\/irasyti/);
    });
  });
}
