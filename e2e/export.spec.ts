import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { exportBehaviour, type ExportBehaviour } from './fake-export-server';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { minFontSize, shot, vilniusDay } from './helpers';

// Profilis -> "Atsisiųsti visus duomenis": one json file of the person's own data, with a made-up server behind the published build.
test.use({ baseURL: 'http://localhost:8082' });

const U = 'aaaaaaaa-0000-4000-8000-000000000001';
const id = (n: number) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, '0')}`;
const FULL = (): ExportBehaviour['tables'] => ({
  log_entries: [1, 2, 3].map((n) => ({ id: id(n), user_id: U, client_id: id(100 + n), name: `Bandomasis ${n}`, reference_food_id: id(800), off_food_id: n === 3 ? id(900) : null, kcal: n === 2 ? null : 100 * n, grams: 100 })),
  foods: [{ id: id(10), user_id: U, name: 'Mano sriuba' }],
  portions: [{ id: id(20), user_id: U, label: 'dubenėlis' }, { id: id(21), user_id: null, label: 'bendra USDA porcija' }],
  recipes: [],
  recipe_items: [],
  targets: [{ id: id(40), user_id: U, valid_from: '2026-01-01', kcal: 2300 }],
  profiles: [{ user_id: U, height_cm: 180 }],
  ai_usage: [],
  measurements: [{ id: id(70), user_id: U, kind: 'weight', amount: 82400 }, { id: id(71), user_id: U, kind: 'water', amount: 250 }],
  off_foods: [{ id: id(900), name: 'Bandomasis OFF', barcode: '4770000000001' }],
  reference_foods: [{ id: id(800), source: 'usda', source_id: '1001', name: 'Bandomasis USDA' }],
});

async function start(page: Page, over: Partial<ExportBehaviour> = {}) {
  const data = exportBehaviour({ tables: FULL(), ...over });
  await fakeSupabase(page, foodsBehaviour(), undefined, undefined, undefined, undefined, data);
  await page.goto('/profilis');
  await signIn(page);
  await expect(page.getByRole('heading', { name: lt.exportCopy.title })).toBeVisible(); // signed in and the screen is up
  return data;
}

async function expectFits(page: Page) {
  const w = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
  expect(w.c).toBe(360);
  expect(w.s).toBeLessThanOrEqual(360);
  expect(await minFontSize(page)).toBeGreaterThanOrEqual(12);
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll<HTMLElement>('[role=button],[role=tab],input').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.getAttribute('aria-label') || el.textContent?.slice(0, 20) || el.tagName}: ${Math.round(r.width)}×${Math.round(r.height)}`);
    });
    return out;
  });
  expect(bad, `small controls:\n${bad.join('\n')}`).toEqual([]);
}

const exportButton = (page: Page) => page.getByRole('button', { name: lt.exportCopy.button });

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`all my data, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('one tap downloads one json file with the dated name, the format key and the person\'s own rows; the screen shows the counts', async ({ page }) => {
      const data = await start(page);
      await expect(page.getByText(new RegExp('tikri jūsų duomenys'))).toBeVisible(); // the warning is there before anything is read
      await shot(page, 'profilis-eksportas', scheme);
      await expectFits(page);
      const [download] = await Promise.all([page.waitForEvent('download'), exportButton(page).click()]);
      expect(download.suggestedFilename()).toBe(`eatntrain-kopija-${vilniusDay()}.json`);
      const copy = JSON.parse(readFileSync((await download.path())!, 'utf-8'));
      expect(copy.format).toBe('eatntrain-json-copy-1');
      expect(copy.log_entries).toHaveLength(3);
      expect(copy.log_entries[1].kcal).toBeNull(); // unknown stays null
      expect(copy.portions.map((p: { label: string }) => p.label)).toEqual(['dubenėlis']); // the shared USDA portion is not the person's
      expect(copy.off_foods.map((o: { id: string }) => o.id)).toEqual([id(900)]);
      expect(copy.reference_food_map).toEqual([{ id: id(800), source: 'usda', source_id: '1001' }]);
      expect(copy.off_calls).toEqual([]);
      expect(copy.measurements.map((m: { amount: number }) => m.amount)).toEqual([82400, 250]); // grams and ml, as stored
      for (const t of ['log_entries', 'foods', 'recipes', 'recipe_items', 'targets', 'profiles', 'ai_usage', 'off_foods', 'off_calls', 'measurements']) expect(Array.isArray(copy[t]), t).toBe(true);
      // the screen: the file name, and the rows per table (to compare with docs/KOPIJA-RANKA.md)
      await expect(page.getByText(lt.exportCopy.doneTitle(`eatntrain-kopija-${vilniusDay()}.json`))).toBeVisible();
      await expect(page.getByText(`${lt.exportCopy.tables.log_entries} (log_entries)`)).toBeVisible();
      await expect(page.getByText(lt.exportCopy.total(3 + 1 + 1 + 1 + 1 + 1 + 2)).first()).toBeVisible(); // 3 entries, 1 food, 1 portion, 1 target, 1 profile, 1 off food, 2 measurements
      expect(data.requests.filter((t) => t === 'log_entries')).toHaveLength(2); // a page, then the empty one that ends it
      await shot(page, 'profilis-eksportas-baigta', scheme);
      await expectFits(page);
    });

    test('measurements not in the database yet (migration not applied): the file is still downloaded, without that key, and the screen says so', async ({ page }) => {
      await start(page, { missingTables: ['measurements'] });
      const [download] = await Promise.all([page.waitForEvent('download'), exportButton(page).click()]);
      const copy = JSON.parse(readFileSync((await download.path())!, 'utf-8'));
      expect('measurements' in copy).toBe(false);
      expect(copy.log_entries).toHaveLength(3); // everything else is whole
      expect(copy.format).toBe('eatntrain-json-copy-1');
      await expect(page.getByText(lt.exportCopy.notYet, { exact: true })).toBeVisible();
      await expect(page.getByText(lt.exportCopy.skippedNote)).toBeVisible();
      await expectFits(page);
      await shot(page, 'profilis-eksportas-be-matavimu', scheme);
    });

    test('a long table is read in several pages and nothing is lost or doubled', async ({ page }) => {
      const tables = FULL();
      tables.log_entries = Array.from({ length: 23 }, (_, i) => ({ id: id(1000 + i), user_id: U, client_id: id(2000 + i), name: `Įrašas ${i}`, reference_food_id: null, off_food_id: null }));
      const data = await start(page, { tables, pageCap: 5 });
      const [download] = await Promise.all([page.waitForEvent('download'), exportButton(page).click()]);
      const copy = JSON.parse(readFileSync((await download.path())!, 'utf-8'));
      expect(copy.log_entries).toHaveLength(23);
      expect(new Set(copy.log_entries.map((e: { id: string }) => e.id)).size).toBe(23);
      expect(data.requests.filter((t) => t === 'log_entries')).toHaveLength(6);
    });

    test('a double tap makes ONE export, and the button is off while it works', async ({ page }) => {
      const data = await start(page, { delayMs: 250 });
      const [download] = await Promise.all([page.waitForEvent('download'), (async () => { await exportButton(page).click(); await exportButton(page).click({ force: true }).catch(() => undefined); })()]);
      expect(download.suggestedFilename()).toContain('eatntrain-kopija-');
      await expect(page.getByText(new RegExp('Atsisiųsta:'))).toBeVisible();
      expect(data.requests.filter((t) => t === 'log_entries')).toHaveLength(2); // one export, not two
    });

    test('a failure: a plain message and NO file; then "Bandyti dar kartą" gives the whole file', async ({ page }) => {
      const data = await start(page, { failTable: 'foods' });
      let downloads = 0;
      page.on('download', () => (downloads += 1));
      await exportButton(page).click();
      await expect(page.getByText(new RegExp(lt.exportCopy.errOffline))).toBeVisible();
      expect(downloads).toBe(0);
      await expectFits(page);
      await shot(page, 'profilis-eksportas-klaida', scheme);
      data.failTable = null;
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: lt.exportCopy.retry }).click()]);
      const copy = JSON.parse(readFileSync((await download.path())!, 'utf-8'));
      expect(copy.foods).toHaveLength(1);
      expect(copy.log_entries).toHaveLength(3);
      await expect(page.getByText(new RegExp(lt.exportCopy.errOffline))).toHaveCount(0);
    });

    test('an empty account: the file is still made and the screen says there is nothing in it yet', async ({ page }) => {
      await start(page, { tables: {} });
      const [download] = await Promise.all([page.waitForEvent('download'), exportButton(page).click()]);
      const copy = JSON.parse(readFileSync((await download.path())!, 'utf-8'));
      expect(copy.format).toBe('eatntrain-json-copy-1');
      expect(copy.log_entries).toEqual([]);
      await expect(page.getByText(lt.exportCopy.emptyAccount)).toBeVisible();
      await expect(page.getByText(lt.exportCopy.total(0))).toBeVisible();
      await expectFits(page);
    });
  });
}
