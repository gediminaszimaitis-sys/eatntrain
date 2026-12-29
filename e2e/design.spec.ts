import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { tokens } from '../src/theme/tokens';
import { contrastRatio } from '../src/theme/contrast';
import { diaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { minFontSize } from './helpers';

// /dizainas: the design preview of style B (sketch build, no login). The shots go to SHOT_DIR (not into git).
const SHOTS = process.env.UI_SHOT_DIR;

async function noSideways(page: Page) {
  const w = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
  expect(w.c).toBe(360);
  expect(w.s).toBeLessThanOrEqual(360);
}

/** Buttons and fields on the page are at least 44 px high/wide. */
async function touchTargets(page: Page) {
  const small = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll<HTMLElement>('[role=button],[role=radio],[role=link],input,textarea').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.getAttribute('aria-label') ?? el.textContent?.slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    });
    return out;
  });
  expect(small).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`/dizainas (${scheme})`, () => {
    test.use({ colorScheme: scheme });

    test('shows every part, fits 360 px, the fonts load and the Lithuanian line is visible for all six', async ({ page }) => {
      await page.goto('/dizainas');
      await expect(page.getByRole('heading', { name: lt.design.title, level: 1 })).toBeVisible();
      for (const h of [lt.design.colors, lt.design.fonts, lt.design.scale, lt.design.shapes, lt.design.icons, lt.design.components]) {
        await expect(page.getByRole('heading', { name: h, level: 2 })).toBeVisible();
      }
      await page.evaluate(() => document.fonts.ready);
      for (const family of ['SpaceGrotesk_700Bold', 'Inter_400Regular', 'JetBrainsMono_700Bold']) {
        expect(await page.evaluate((f) => document.fonts.check(`16px ${f}`), family)).toBe(true);
      }
      for (const key of ['heading', 'body', 'bodyMedium', 'bodySemi', 'bodyBold', 'mono']) {
        const el = page.getByTestId(`font-${key}`);
        await expect(el).toBeVisible();
        await expect(el).toHaveText(lt.design.sample);
        // the sample must be readable in THIS theme (it was black on black in dark): the colour is the theme's text token
        const color = await el.evaluate((n) => getComputedStyle(n).color);
        const hex = tokens[scheme].color.text.replace('#', '');
        const want = `rgb(${parseInt(hex.slice(0, 2), 16)}, ${parseInt(hex.slice(2, 4), 16)}, ${parseInt(hex.slice(4, 6), 16)})`;
        expect(color).toBe(want);
        expect(contrastRatio(tokens[scheme].color.text, tokens[scheme].color.bg)).toBeGreaterThanOrEqual(4.5);
      }
      await noSideways(page);
      expect(await minFontSize(page)).toBeGreaterThanOrEqual(12);
      // every contrast row says "tinka"
      await expect(page.getByTestId('contrast-list').getByText(lt.design.fail, { exact: true })).toHaveCount(0);
      await touchTargets(page);
      if (SHOTS) {
        await page.setViewportSize({ width: 360, height: 5200 });
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${SHOTS}/dizainas-${scheme}.png` });
      }
    });

    test('theme switch, bottom sheet and toast with undo', async ({ page }) => {
      await page.goto('/dizainas');
      const other = scheme === 'light' ? lt.design.themeDark : lt.design.themeLight;
      await page.getByRole('radio', { name: other }).click();
      await expect(page.getByRole('radio', { name: other })).toHaveAttribute('aria-checked', 'true');

      await page.getByRole('button', { name: lt.design.toastShow }).scrollIntoViewIfNeeded();
      await page.getByRole('button', { name: lt.design.toastShow }).click();
      await expect(page.getByText(lt.design.toastText)).toBeVisible();
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText(lt.design.toastText)).toHaveCount(0);

      await page.getByRole('button', { name: lt.design.sheetOpen }).scrollIntoViewIfNeeded();
      await page.getByRole('button', { name: lt.design.sheetOpen }).click();
      const dialog = page.getByRole('dialog', { name: lt.design.sheetTitle });
      await expect(dialog).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/sheet-${scheme}.png` });
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await page.getByRole('button', { name: lt.design.sheetOpen }).click();
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: lt.common.close }).click();
      await expect(dialog).toHaveCount(0);
    });
  });
}

test('Profilis has the link to the design preview at the bottom', async ({ page }) => {
  await page.goto('/profilis');
  await page.getByRole('link', { name: lt.design.link }).click();
  await expect(page.getByRole('heading', { name: lt.design.title, level: 1 })).toBeVisible();
});

test.describe('published build', () => {
  test.use({ baseURL: 'http://localhost:8082' });
  test('after login, Profilis -> Dizaino peržiūra opens the preview', async ({ page }) => {
    await fakeSupabase(page, foodsBehaviour(), diaryBehaviour());
    await page.goto('/profilis');
    await signIn(page);
    await page.getByRole('link', { name: lt.design.link }).click();
    await expect(page.getByRole('heading', { name: lt.design.title, level: 1 })).toBeVisible();
  });
});
