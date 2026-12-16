import { expect, test } from '@playwright/test';

import { lt } from '../src/i18n/lt';

const SHOT_DIR = process.env.SCREENSHOT_DIR ?? 'test-results/screens';

const screens = [
  { key: 'day', path: '/', tab: lt.tabs.day, title: lt.screens.day.title, file: 'diena' },
  { key: 'log', path: '/registruoti', tab: lt.tabs.log, title: lt.screens.log.title, file: 'registruoti' },
  { key: 'foods', path: '/produktai', tab: lt.tabs.foods, title: lt.screens.foods.title, file: 'produktai' },
  { key: 'trends', path: '/tendencijos', tab: lt.tabs.trends, title: lt.screens.trends.title, file: 'tendencijos' },
  { key: 'settings', path: '/nustatymai', tab: lt.tabs.settings, title: lt.screens.settings.title, file: 'nustatymai' },
] as const;

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme });

    for (const s of screens) {
      test(`${s.key} screen opens at 360 px without horizontal scroll`, async ({ page }) => {
        await page.goto(s.path);
        await expect(page.getByRole('heading', { name: s.title })).toBeVisible();
        await expect(page.getByText(lt.screens[s.key].emptyTitle)).toBeVisible();

        const widths = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          client: document.documentElement.clientWidth,
          body: document.body.scrollWidth,
        }));
        expect(widths.client).toBe(360);
        expect(widths.scroll).toBeLessThanOrEqual(360);
        expect(widths.body).toBeLessThanOrEqual(360);

        // All five tabs visible, each at least 44 px tall and inside the viewport.
        for (const t of screens) {
          const tab = page.getByRole('tab', { name: t.tab });
          await expect(tab).toBeVisible();
          const box = await tab.boundingBox();
          expect(box!.height).toBeGreaterThanOrEqual(44);
          expect(box!.width).toBeGreaterThanOrEqual(44);
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(360);
          // Label must not be cut off with "…".
          const truncated = await tab.getByText(t.tab, { exact: true }).evaluate(
            (el) => el.scrollWidth > el.clientWidth,
          );
          expect(truncated, `tab label "${t.tab}" is truncated`).toBe(false);
        }

        await page.screenshot({ path: `${SHOT_DIR}/${s.file}-${scheme}.png` });
      });
    }

    test('bottom navigation opens every screen', async ({ page }) => {
      await page.goto('/');
      for (const s of screens) {
        await page.getByRole('tab', { name: s.tab }).click();
        await expect(page.getByRole('heading', { name: s.title })).toBeVisible();
      }
    });
  });
}
