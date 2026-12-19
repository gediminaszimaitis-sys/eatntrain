import { expect, test, chromium, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareZXingModule, writeBarcode } from 'zxing-wasm/writer';

import { lt } from '../src/i18n/lt';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { shot } from './helpers';

// Barcode scanner (Skenuoti): a photo of the code, typing the digits, the live camera (a fake camera that plays a picture of a code),
// the search among the person's own products, adding a code to a product. The published build with a made-up server.
test.use({ baseURL: 'http://localhost:8082' });

const CODE = '5901234123457'; // invented, valid EAN-13
const CODE_B = '4006381333931';
const INTERNAL = '2112345678900'; // starts with 2: an in-store code (check digit made valid below)
const withCheck = (body: string) => body + String((10 - (body.split('').reverse().reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 3 : 1), 0) % 10)) % 10);

let writerReady: Promise<void> | null = null;
async function barcodePng(text: string, format = 'EAN-13'): Promise<Buffer> {
  writerReady ??= prepareZXingModule({
    overrides: { wasmBinary: readFileSync('node_modules/zxing-wasm/dist/writer/zxing_writer.wasm') as unknown as ArrayBuffer },
    fireImmediately: true,
  }).then(() => undefined);
  await writerReady;
  const r = await writeBarcode(text, { format: format as 'EAN-13', scale: 5, withQuietZones: true, addHRT: false });
  if (!r.image) throw new Error(r.error);
  return Buffer.from(await r.image.arrayBuffer());
}

let nextId = 1;
const ownRow = (name: string, over: Record<string, unknown> = {}) => ({
  id: `a0000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`, user_id: 'u', name, brand: null, barcode: null, verification: 'unverified', value_origin: 'manual', form: null, label_checked_at: null,
  kcal_per100: '45.0', protein_g_per100: '2.500', fat_g_per100: null, carbs_g_per100: null, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null,
  extra_nutrients: {}, deleted_at: null, ...over,
});

async function start(page: Page, path: string, seed: Record<string, unknown>[] = []) {
  const diary: DiaryBehaviour = diaryBehaviour();
  diary.foods.push(...seed);
  await fakeSupabase(page, foodsBehaviour(), diary, photoBehaviour());
  await page.goto(path);
  await signIn(page);
  return { diary };
}
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });

async function expectFits(page: Page) {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > 360) out.push('wider than 360');
    document.querySelectorAll<HTMLElement>('[role=button],input').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.height < 43.5) out.push(`${el.getAttribute('aria-label') || el.textContent?.slice(0, 20)}: ${Math.round(r.height)}`);
      if (r.left < -0.5 || r.right > 360.5) out.push('outside window');
    });
    return out;
  });
  expect(bad).toEqual([]);
}

/** A photo of a code through the "Nufotografuoti kodą" button. */
async function photoOf(page: Page, png: Buffer) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: lt.scan.photoButton }).click()]);
  await chooser.setFiles({ name: 'kodas.png', mimeType: 'image/png', buffer: png });
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`barcode, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 }, permissions: [] });

    test('Produktai → Skenuoti: photo of the code (the WASM file comes from our own site), not found → new product with the code → scan again finds it → logged as "barcode"', async ({ page }) => {
      const wasmHosts: string[] = [];
      page.on('request', (r) => { if (r.url().endsWith('.wasm')) wasmHosts.push(new URL(r.url()).host); });
      const { diary } = await start(page, '/produktai');
      await page.getByRole('button', { name: lt.scan.scanButton }).click();
      await expect(page.getByRole('button', { name: lt.scan.photoButton })).toBeVisible();
      await expect(field(page, lt.scan.manualLabel)).toBeVisible();
      await expectFits(page);
      await shot(page, 'skenuoti-pradzia', scheme);
      await photoOf(page, await barcodePng(CODE));
      await expect(page.getByText(lt.scan.notFoundTitle)).toBeVisible();
      await expect(page.getByText('5 901234 123457')).toBeVisible();
      expect(wasmHosts).toEqual(['localhost:8082']); // never a CDN
      await expectFits(page);
      await shot(page, 'skenuoti-nerasta', scheme);
      await page.getByRole('button', { name: lt.scan.newWithCode }).click();
      await page.getByRole('button', { name: lt.own.pathHand }).click();
      await expect(page.getByText(lt.scan.willSaveCode('5 901234 123457'))).toBeVisible();
      await field(page, lt.own.name).fill('Mano jogurtas');
      await field(page, lt.own.fields.kcal).fill('60');
      await page.getByRole('button', { name: lt.own.save }).click();
      await expect(page.getByText(lt.own.barcodeLine('5 901234 123457'))).toBeVisible();
      expect(diary.foods[0]).toMatchObject({ name: 'Mano jogurtas', barcode: CODE });
      // scan again: now it is found among the person's own products
      await page.goto('/skenuoti');
      await field(page, lt.scan.manualLabel).fill(CODE);
      await page.getByRole('button', { name: lt.scan.manualButton }).click();
      await expect(page.getByText(lt.scan.foundTitle)).toBeVisible();
      await shot(page, 'skenuoti-rasta', scheme);
      await page.getByRole('button', { name: lt.scan.open }).click();
      await field(page, lt.live.formGramsLabel).fill('150');
      await page.getByRole('button', { name: lt.live.formSubmit }).click();
      await expect(page.getByText(/Mano jogurtas/).first()).toBeVisible();
      expect((diary.logBodies[0] as { p_method: string }).p_method).toBe('barcode');
    });

    test('typed digits: wrong check digit, wrong length and an in-store code are explained; a spaced code works', async ({ page }) => {
      await start(page, '/skenuoti');
      const type = async (text: string) => { await field(page, lt.scan.manualLabel).fill(text); await page.getByRole('button', { name: lt.scan.manualButton }).click(); };
      await type('5901234123458');
      await expect(page.getByText(lt.scan.problem.checkDigit)).toBeVisible();
      await expectFits(page);
      await shot(page, 'skenuoti-klaida', scheme);
      await type('12345');
      await expect(page.getByText(lt.scan.problem.length)).toBeVisible();
      await type('59012a');
      await expect(page.getByText(lt.scan.problem.notDigits)).toBeVisible();
      await type(withCheck(INTERNAL.slice(0, 12)));
      await expect(page.getByText('⚠ ' + lt.scan.internalTitle)).toBeVisible();
      await expect(page.getByText(lt.scan.notFoundTitle)).toHaveCount(0); // it is not even looked up
      await shot(page, 'skenuoti-svarstykliu', scheme);
      await type('590 1234-123457');
      await expect(page.getByText(lt.scan.notFoundTitle)).toBeVisible();
    });

    test('a photo with no code in it says so; the person can type instead', async ({ page }) => {
      await start(page, '/skenuoti');
      const blank = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 300, 200); return c.toDataURL('image/png').split(',')[1]; });
      await photoOf(page, Buffer.from(blank, 'base64'));
      await expect(page.getByText('⚠ ' + lt.scan.photoNone)).toBeVisible();
      await expectFits(page);
      await shot(page, 'skenuoti-nuotrauka-be-kodo', scheme);
      await field(page, lt.scan.manualLabel).fill(CODE);
      await page.getByRole('button', { name: lt.scan.manualButton }).click();
      await expect(page.getByText(lt.scan.notFoundTitle)).toBeVisible();
    });

    test('the code goes onto an existing product; another product that has it is named, and nothing is moved', async ({ page }) => {
      const a = ownRow('Mano sriuba');
      const b = ownRow('Mano duona', { barcode: CODE_B });
      const { diary } = await start(page, `/produktas/${a.id}`, [a, b]);
      await expect(page.getByRole('button', { name: lt.own.barcodeAdd })).toBeVisible();
      await expectFits(page);
      await shot(page, 'produktas-be-kodo', scheme);
      await page.getByRole('button', { name: lt.own.barcodeAdd }).click();
      await field(page, lt.scan.manualLabel).fill(CODE_B);
      await page.getByRole('button', { name: lt.scan.manualButton }).click();
      await expect(page.getByText('⚠ ' + lt.scan.taken('Mano duona'))).toBeVisible();
      await shot(page, 'kodas-jau-yra', scheme);
      expect(a.barcode).toBeNull();
      await page.getByRole('button', { name: lt.scan.openHolder }).click();
      await expect(page.getByText(lt.own.barcodeLine('4 006381 333931'))).toBeVisible();
      // a free code goes on
      await page.goto(`/skenuoti?produktui=${a.id}`);
      await field(page, lt.scan.manualLabel).fill(CODE);
      await page.getByRole('button', { name: lt.scan.manualButton }).click();
      await expect(page.getByText(lt.own.barcodeLine('5 901234 123457'))).toBeVisible();
      expect(diary.foods.find((f) => f.id === a.id)).toMatchObject({ barcode: CODE });
      await expect(page.getByRole('button', { name: lt.own.barcodeRemove })).toBeVisible();
      await shot(page, 'produktas-su-kodu', scheme);
      await page.getByRole('button', { name: lt.own.barcodeRemove }).click();
      await expect(page.getByRole('button', { name: lt.own.barcodeAdd })).toBeVisible();
      expect(diary.foods.find((f) => f.id === a.id)).toMatchObject({ barcode: null });
    });

    test('not found: the code can be put on a product that already exists', async ({ page }) => {
      const a = ownRow('Mano sriuba');
      const { diary } = await start(page, '/skenuoti', [a]);
      await field(page, lt.scan.manualLabel).fill(CODE);
      await page.getByRole('button', { name: lt.scan.manualButton }).click();
      await page.getByRole('button', { name: lt.scan.addToExisting }).click();
      await expect(page.getByText(lt.scan.pickTitle)).toBeVisible();
      await expectFits(page);
      await shot(page, 'skenuoti-pasirinkti-produkta', scheme);
      await page.getByText('Mano sriuba').first().click();
      await expect(page.getByText(lt.own.barcodeLine('5 901234 123457'))).toBeVisible();
      expect(diary.foods[0]).toMatchObject({ barcode: CODE });
    });

    test('deleted product, its code given to another product, then "Atšaukti": a clear message and "Atkurti be kodo"', async ({ page }) => {
      const a = ownRow('Senas jogurtas', { barcode: CODE });
      const { diary } = await start(page, `/produktas/${a.id}`, [a]);
      await page.getByRole('button', { name: lt.own.deleteButton }).click();
      await expect(page.getByText(lt.own.deleted('Senas jogurtas'))).toBeVisible();
      // the same code goes to a new product (allowed: the old one is deleted)
      diary.foods.push(ownRow('Naujas jogurtas', { barcode: CODE }));
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText('⚠ ' + lt.own.restoreClash('Naujas jogurtas'))).toBeVisible();
      await shot(page, 'atkurti-kodas-uzimtas', scheme);
      expect(a.deleted_at).not.toBeNull();
      await page.getByRole('button', { name: lt.own.restoreWithoutCode }).click();
      await expect(page.getByText(lt.own.restored)).toBeVisible();
      expect(a).toMatchObject({ deleted_at: null, barcode: null });
      expect(diary.foods[1]).toMatchObject({ barcode: CODE });
    });
  });
}

test.describe('camera', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('no camera permission: an explanation, and the photo and typing still work', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
    });
    await start(page, '/skenuoti');
    await expect(page.getByText(lt.scan.deniedTitle)).toBeVisible();
    await expect(page.getByRole('button', { name: lt.scan.cameraRetry })).toBeVisible();
    await expectFits(page);
    await shot(page, 'skenuoti-kamera-neleista', 'light');
    await photoOf(page, await barcodePng(CODE));
    await expect(page.getByText(lt.scan.notFoundTitle)).toBeVisible();
  });

  test('no camera at all: the same', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('none', 'NotFoundError'));
    });
    await start(page, '/skenuoti');
    await expect(page.getByText(lt.scan.unavailableTitle)).toBeVisible();
  });
});

test.describe('live camera (a fake camera plays a picture of a code)', () => {
  let file = '';
  test.beforeAll(async () => {
    // a short "video": the same picture (a code on white) many times, as an .mjpeg file the browser can use as a camera
    const png = await barcodePng(CODE);
    const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    const page = await browser.newPage();
    const jpeg = await page.evaluate(async (b64) => {
      const img = new Image();
      await new Promise<void>((ok) => { img.onload = () => ok(); img.src = 'data:image/png;base64,' + b64; });
      const c = document.createElement('canvas');
      c.width = 640; c.height = 480;
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff'; g.fillRect(0, 0, 640, 480);
      const w = 440; const h = (img.height / img.width) * w;
      g.drawImage(img, (640 - w) / 2, (480 - h) / 2, w, h);
      return c.toDataURL('image/jpeg', 0.95).split(',')[1];
    }, png.toString('base64'));
    await browser.close();
    file = join(mkdtempSync(join(tmpdir(), 'cam-')), 'code.mjpeg');
    writeFileSync(file, Buffer.concat(Array.from({ length: 60 }, () => Buffer.from(jpeg, 'base64'))));
  });

  test('the camera reads the code, then is switched off', async ({ browser: _b }) => {
    const b = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${file}`],
    });
    const context = await b.newContext({ baseURL: 'http://localhost:8082', viewport: { width: 360, height: 740 }, permissions: ['camera'] });
    const page = await context.newPage();
    await start(page, '/skenuoti');
    await expect(page.getByText('5 901234 123457')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(lt.scan.notFoundTitle)).toBeVisible();
    await shot(page, 'skenuoti-kamera-rasta', 'light');
    // switched off: no video track is live any more after the screen changed
    const live = await page.evaluate(() => document.querySelectorAll('video').length);
    expect(live).toBe(0);
    await b.close();
  });
});
