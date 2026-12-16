import { expect, test } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { SHOT_DIR, shot, vilniusDay } from './helpers';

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
  { name: 'diena-vakar', path: `/?diena=${vilniusDay(1)}` },
  { name: 'irasyti-vakar', path: `/irasyti?valgis=pietus&diena=${vilniusDay(1)}` },
  { name: 'produktas-vakar', path: `/produktas/obuolys?valgis=pietus&diena=${vilniusDay(1)}` },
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

    test('irasas-taisymas', async ({ page }) => {
      await page.goto('/');
      await page.getByLabel(`${lt.day.entryOpen}: Bananas`).click();
      await expect(page.getByRole('button', { name: new RegExp(lt.product.save) })).toBeVisible();
      await shot(page, 'irasas-taisymas', scheme);
    });

    test('irasas-taisymas-vakar', async ({ page }) => {
      await page.goto(`/?diena=${vilniusDay(1)}`);
      await page.getByLabel(`${lt.day.entryOpen}: Lašiša, kepta`).click();
      await expect(page.getByTestId('day-banner')).toBeVisible();
      await shot(page, 'irasas-taisymas-vakar', scheme);
    });

    test('diena-istrinta-atsaukti', async ({ page }) => {
      await page.goto('/');
      await page.getByLabel(`${lt.day.entryOpen}: Bananas`).click();
      await page.getByRole('button', { name: new RegExp(lt.product.remove) }).click();
      await expect(page.getByRole('button', { name: lt.common.cancel })).toBeVisible();
      await shot(page, 'diena-istrinta-atsaukti', scheme, false);
    });

    test('irasyti-atsaukti', async ({ page }) => {
      await page.goto('/irasyti');
      await page.getByRole('button', { name: /^Įrašyti: Kiaušinis virtas/ }).click();
      await expect(page.getByRole('button', { name: lt.common.cancel })).toBeVisible();
      await shot(page, 'irasyti-atsaukti', scheme, false);
    });
  });
}

// Close-up of the bottom bar (4× zoom) to check that no letter is cut off.
for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} tab bar close-up`, () => {
    test.use({ colorScheme: scheme, deviceScaleFactor: 4 });
    for (const [name, path] of [['diena', '/'], ['irasyti', '/irasyti'], ['pokytis', '/pokytis']] as const) {
      test(name, async ({ page }) => {
        await page.goto(path);
        const bar = page.getByRole('tablist').filter({ has: page.getByRole('tab', { name: lt.tabs.profile }) });
        await expect(bar).toBeVisible();
        await bar.screenshot({ path: `${SHOT_DIR}/apatine-juosta-${name}-${scheme}.png` });
      });
    }
  });
}
