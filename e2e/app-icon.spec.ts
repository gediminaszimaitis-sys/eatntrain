import { expect, test } from '@playwright/test';

// The published build carries the app icon: favicon, apple-touch-icon (180 x 180) and a manifest with 192 / 512 icons, all served as files (not as the app's index.html).
const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20), signature: b.subarray(0, 8).toString('hex') });
const PNG = '89504e470d0a1a0a';

for (const base of ['http://localhost:8082', 'http://localhost:8081']) {
  test.describe(base, () => {
    test.use({ baseURL: base });

    test('the page links the icon, the apple-touch-icon and the manifest; the iPhone title is EATnTRAIN', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('link[rel="icon"]').first()).toHaveAttribute('href', /favicon/);
      await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/apple-touch-icon.png');
      await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
      await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'EATnTRAIN');
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#111312');
    });

    test('every favicon opens (200) and is the right kind of file', async ({ page, request }) => {
      await page.goto('/');
      const hrefs = await page.locator('link[rel="icon"]').evaluateAll((els) => els.map((e) => (e as HTMLLinkElement).getAttribute('href')!));
      expect(hrefs.length).toBeGreaterThanOrEqual(3);
      for (const href of hrefs) {
        const r = await request.get(href);
        expect(r.status(), href).toBe(200);
        expect(r.headers()['content-type'] ?? '', href).not.toMatch(/text\/html/);
      }
      const ico = await (await request.get('/favicon.ico')).body();
      expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 3]); // an icon file with 16, 32 and 48
      expect([ico[6], ico[22], ico[38]]).toEqual([16, 32, 48]);
      const p32 = pngSize(await (await request.get('/favicon-32.png')).body());
      expect([p32.signature, p32.w, p32.h]).toEqual([PNG, 32, 32]);
    });

    test('the apple-touch-icon opens and is 180 x 180', async ({ page, request }) => {
      await page.goto('/');
      const href = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
      const r = await request.get(href!);
      expect(r.status()).toBe(200);
      const s = pngSize(await r.body());
      expect([s.signature, s.w, s.h]).toEqual([PNG, 180, 180]);
    });

    test('the manifest opens, is named EATnTRAIN and its 192 / 512 icons (also the maskable ones) open with the sizes they say', async ({ page, request }) => {
      await page.goto('/');
      const href = await page.locator('link[rel="manifest"]').getAttribute('href');
      const r = await request.get(href!);
      expect(r.status()).toBe(200);
      const m = await r.json();
      expect(m).toMatchObject({ name: 'EATnTRAIN', short_name: 'EATnTRAIN', display: 'standalone', theme_color: '#111312', background_color: '#111312', start_url: '/' });
      const seen = new Set<string>();
      for (const icon of m.icons as { src: string; sizes: string; purpose: string }[]) {
        const res = await request.get(icon.src);
        expect(res.status(), icon.src).toBe(200);
        const s = pngSize(await res.body());
        const [w, h] = icon.sizes.split('x').map(Number);
        expect([s.signature, s.w, s.h], icon.src).toEqual([PNG, w, h]);
        seen.add(`${icon.purpose}:${w}`);
      }
      expect([...seen].sort()).toEqual(['any:192', 'any:512', 'maskable:192', 'maskable:512']);
    });
  });
}
