import { createHash } from 'node:crypto';

import { expect, test, type Page, type Request } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { accountBehaviour, type AccountBehaviour, type MeasurementRow } from './fake-account-server';
import { diaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { minFontSize, shot, vilniusDay } from './helpers';

// Apple Sveikatos importas: the personal key in Profilis (made in the browser, shown once, only its hash goes out) and the source tag of imported records.
test.use({ baseURL: 'http://localhost:8082' });

const TODAY = vilniusDay();
const KEY_RE = /^eth_([A-Za-z0-9_-]{8})_([A-Za-z0-9_-]{43})$/;
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

type Seen = { url: string; body: string }[];
async function start(page: Page, path: string, account: Partial<AccountBehaviour> = {}) {
  const state = accountBehaviour(account);
  const seen: Seen = [];
  page.on('request', (r: Request) => seen.push({ url: r.url(), body: r.postData() ?? '' }));
  await fakeSupabase(page, foodsBehaviour(), diaryBehaviour(), undefined, state);
  await page.goto(path);
  await signIn(page);
  return { state, seen };
}
const startProfile = async (page: Page, account: Partial<AccountBehaviour> = {}) => {
  const r = await start(page, '/profilis', account);
  await expect(page.getByRole('heading', { name: lt.healthImport.title, level: 2 })).toBeVisible();
  return r;
};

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

const keyText = (page: Page) => page.getByTestId('health-key-value').innerText();
const storageDump = (page: Page) => page.evaluate(() => JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage } }));

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`Apple Sveikatos importas, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 }, permissions: ['clipboard-read', 'clipboard-write'] });

    test('no key yet says so; create shows the key once, only its hash goes out; "Išsaugojau" hides it for good; a reload shows no secret', async ({ page }) => {
      const { state, seen } = await startProfile(page);
      await expect(page.getByText(lt.healthImport.noKey)).toBeVisible();
      await page.getByRole('button', { name: lt.healthImport.create }).scrollIntoViewIfNeeded();
      await shot(page, 'profilis-apple-sveikata-nera', scheme);

      await page.getByRole('button', { name: lt.healthImport.create }).click();
      await expect(page.getByTestId('health-key-value')).toBeVisible();
      const key = await keyText(page);
      const m = KEY_RE.exec(key);
      expect(m, key).not.toBeNull();
      await expect(page.getByText(lt.healthImport.shownWarn)).toBeVisible();
      await expect(page.getByText(lt.healthImport.shownWarn2)).toBeVisible();
      await expect(page.getByText('/functions/v1/health-import', { exact: false })).toBeVisible();
      await expectFits(page);
      await shot(page, 'profilis-apple-sveikata-raktas', scheme);

      // the copy button puts the key on the clipboard
      await page.getByRole('button', { name: lt.healthImport.copyKey }).click();
      await expect(page.getByText(lt.healthImport.copied)).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(key);

      // what the database got: the public id and the hash of the whole key, nothing else
      const creates = seen.filter((r) => r.url.includes('/rpc/create_health_key'));
      expect(creates).toHaveLength(1);
      expect(JSON.parse(creates[0].body)).toEqual({ p_key_id: m![1], p_key_hash: sha256(key), p_label: null });
      // the secret part is in NO request at all (body or address), and the whole key neither
      for (const r of seen) {
        expect(r.url + r.body).not.toContain(m![2]);
        expect(r.url + r.body).not.toContain(key);
      }
      expect(state.healthKeys).toHaveLength(1);
      expect(JSON.stringify(state.healthKeys)).not.toContain(m![2]);

      await page.getByRole('button', { name: lt.healthImport.saved }).click();
      await expect(page.getByTestId('health-key-value')).toHaveCount(0);
      await expect(page.getByText(lt.healthImport.keyIdLine(m![1]))).toBeVisible();
      await expect(page.getByText(lt.healthImport.neverUsed)).toBeVisible();
      await shot(page, 'profilis-apple-sveikata-aktyvus', scheme);

      // reload: no secret anywhere (page, storage, address)
      await page.reload();
      await expect(page.getByText(lt.healthImport.keyIdLine(m![1]))).toBeVisible();
      expect(await page.content()).not.toContain(m![2]);
      expect(await storageDump(page)).not.toContain(m![2]);
      expect(page.url()).not.toContain(m![2]);
      // and the list never asked for the hash
      expect(state.healthKeySelects.length).toBeGreaterThan(0);
      for (const sel of state.healthKeySelects) expect(sel).not.toMatch(/key_hash|\*/);
    });

    test('replacing asks first and warns that the old key stops working; the old one is revoked and the new one shown once', async ({ page }) => {
      const old = { id: '99999999-0000-4000-8000-000000000009', key_id: 'oldkey_1', key_hash: 'b'.repeat(64), label: null, created_at: '2026-12-20T09:00:00Z', last_used_at: '2026-12-24T20:00:00Z', revoked_at: null };
      const { state } = await startProfile(page, { healthKeys: [old] });
      await expect(page.getByText(lt.healthImport.keyIdLine('oldkey_1'))).toBeVisible();
      await expect(page.getByText(lt.healthImport.lastUsedLine('gruodžio 24 d.'))).toBeVisible();
      await page.getByRole('button', { name: lt.healthImport.replaceTitle }).click();
      await expect(page.getByText(lt.healthImport.replaceWarn)).toBeVisible();
      expect(state.healthKeyCalls).not.toContain('create');
      await shot(page, 'profilis-apple-sveikata-keisti', scheme);
      await page.getByRole('button', { name: lt.healthImport.replaceYes }).click();
      await expect(page.getByTestId('health-key-value')).toBeVisible();
      expect(state.healthKeys.filter((k) => k.revoked_at === null)).toHaveLength(1);
      expect(state.healthKeys.find((k) => k.key_id === 'oldkey_1')?.revoked_at).not.toBeNull();
    });

    test('revoke asks first; after yes there is no active key', async ({ page }) => {
      const old = { id: '99999999-0000-4000-8000-000000000009', key_id: 'oldkey_1', key_hash: 'b'.repeat(64), label: null, created_at: '2026-12-20T09:00:00Z', last_used_at: null, revoked_at: null };
      const { state } = await startProfile(page, { healthKeys: [old] });
      await page.getByRole('button', { name: lt.healthImport.revoke }).click();
      await expect(page.getByText(lt.healthImport.revokeWarn)).toBeVisible();
      expect(state.healthKeyCalls).not.toContain('revoke');
      await page.getByRole('button', { name: lt.healthImport.revokeYes }).click();
      await expect(page.getByText(lt.healthImport.noKey)).toBeVisible();
      expect(state.healthKeys[0].revoked_at).not.toBeNull();
    });

    test('no internet while saving: an error and a retry that makes ONE key, shown only after it is saved', async ({ page }) => {
      const { state, seen } = await startProfile(page, { failKeyCreate: 1 });
      await page.getByRole('button', { name: lt.healthImport.create }).click();
      await expect(page.getByText(lt.healthImport.errOffline)).toBeVisible();
      await expect(page.getByTestId('health-key-value')).toHaveCount(0);
      await shot(page, 'profilis-apple-sveikata-klaida', scheme);
      await page.getByRole('button', { name: lt.healthImport.retry }).click();
      await expect(page.getByTestId('health-key-value')).toBeVisible();
      const creates = seen.filter((r) => r.url.includes('/rpc/create_health_key'));
      expect(creates).toHaveLength(2);
      expect(creates[1].body).toBe(creates[0].body); // the SAME id and hash
      expect(state.healthKeys).toHaveLength(1);
      const key = await keyText(page);
      expect(JSON.parse(creates[1].body).p_key_hash).toBe(sha256(key));
    });

    test('the public id is taken: another one is made, silently, once', async ({ page }) => {
      const { state, seen } = await startProfile(page, { keyIdTakenOnce: true });
      await page.getByRole('button', { name: lt.healthImport.create }).click();
      await expect(page.getByTestId('health-key-value')).toBeVisible();
      const creates = seen.filter((r) => r.url.includes('/rpc/create_health_key'));
      expect(creates).toHaveLength(2);
      expect(JSON.parse(creates[1].body).p_key_id).not.toBe(JSON.parse(creates[0].body).p_key_id);
      const key = await keyText(page);
      expect(JSON.parse(creates[1].body)).toMatchObject({ p_key_id: KEY_RE.exec(key)![1], p_key_hash: sha256(key) });
      expect(state.healthKeys).toHaveLength(1);
    });

    test('the instructions open and carry the locked-phone note', async ({ page }) => {
      await startProfile(page);
      await page.getByText(lt.healthImport.howTitle).click();
      await expect(page.getByText(lt.healthImport.locked)).toBeVisible();
      await expect(page.getByText(`1. ${lt.healthImport.steps[0]}`)).toBeVisible();
      await expectFits(page);
      await shot(page, 'profilis-apple-sveikata-instrukcija', scheme);
    });
  });

  test.describe(`imported records have a source tag, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });
    const rec = (n: number, kind: 'water' | 'weight', amount: number, source: string, day = TODAY): MeasurementRow => ({
      id: `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`, kind, amount, local_date: day, measured_at: `${day}T06:00:00.000Z`, client_id: `ffffffff-0000-4000-8000-${String(n).padStart(12, '0')}`, deleted_at: null, source,
    });

    test('Diena: imported water has "Apple Sveikata", a typed one has no tag', async ({ page }) => {
      await start(page, '/', { measurements: [rec(1, 'water', 330, 'apple_health_shortcut'), rec(2, 'water', 250, 'manual')] });
      await page.getByTestId('tile-water').click(); // the detailed view opens in place
      await page.getByText(lt.water.records(2)).click();
      await expect(page.getByText(lt.healthImport.tagApple)).toHaveCount(1);
      await shot(page, 'diena-vanduo-apple', scheme);
    });

    test('Pokytis: an imported weighing has the tag, the trend still uses it', async ({ page }) => {
      await start(page, '/pokytis', { measurements: [rec(3, 'weight', 84300, 'apple_health_shortcut'), rec(4, 'weight', 84000, 'manual', vilniusDay(1))] });
      await expect(page.getByRole('heading', { name: lt.trends.title, level: 1 })).toBeVisible();
      await page.getByText(lt.weight.recordsTitle(2)).click();
      await expect(page.getByText(lt.healthImport.tagApple)).toHaveCount(1);
      await shot(page, 'pokytis-svoris-apple', scheme);
    });
  });
}
