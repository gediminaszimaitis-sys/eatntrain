import { expect, test } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { shot } from './helpers';

// Produces the review screenshots (full length, 360 px wide) in light and dark theme.
const screens = [
  { name: 'diena', path: '/' },
  { name: 'irasyti', path: '/irasyti' },
  { name: 'produktai', path: '/produktai' },
  { name: 'produktas', path: '/produktas/juoda-duona' },
  { name: 'pokytis', path: '/pokytis' },
  { name: 'profilis', path: '/profilis' },
] as const;

const extras = [
  { name: 'diena-virsyta', path: '/?scenarijus=virsyta' },
  { name: 'diena-tuscia', path: '/?busena=tuscia' },
  { name: 'diena-krauna', path: '/?busena=krauna' },
  { name: 'diena-klaida', path: '/?busena=klaida' },
  { name: 'produktas-nezinoma', path: '/produktas/cepelinai' },
] as const;

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} screenshots`, () => {
    test.use({ colorScheme: scheme });

    for (const s of [...screens, ...extras]) {
      test(s.name, async ({ page }) => {
        await page.goto(s.path);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('[data-testid="screen-root"]')).toBeVisible();
        await shot(page, s.name, scheme);
      });
    }

    test('irasyti-atsaukti', async ({ page }) => {
      await page.goto('/irasyti');
      await page.getByRole('button', { name: /^Įrašyti: Kiaušinis virtas/ }).click();
      await expect(page.getByRole('button', { name: lt.common.cancel })).toBeVisible();
      await shot(page, 'irasyti-atsaukti', scheme, false);
    });
  });
}
