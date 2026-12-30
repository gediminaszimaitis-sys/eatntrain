import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { noTextOverflow, textContrastProblems } from './helpers';

// UI.2 PR 1: the two preview variants of the compact Day header on /dizainas, 360 px, light and dark theme, with made-up data.
// The real Day is not changed. Screenshots (for the owner's choice) go to UI_SHOT_DIR when it is set.
const SHOTS = process.env.UI_SHOT_DIR;
const VARIANTS = ['a', 'b'] as const;

// the colour swatches "Aa" of the Spalvos section are samples of single colour pairs (checked there), not text of this page
const readable = async (page: Page) => (await textContrastProblems(page, 4.5)).filter((l) => !l.startsWith('Aa:'));

async function open(page: Page) {
  await page.goto('/dizainas');
  await expect(page.getByRole('heading', { name: lt.dayHeader.section, level: 2 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`Dienos viršus, variantai (${scheme})`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 800 } });

    for (const v of VARIANTS) {
      test(`${v.toUpperCase()}: four states, texts, icon for over, unknown shown as a dash, hit areas`, async ({ page }) => {
        await open(page);
        const block = page.getByTestId(`day-header-variant-${v}`);
        await block.scrollIntoViewIfNeeded();
        await expect(block.getByRole('heading', { name: v === 'a' ? lt.dayHeader.variantA : lt.dayHeader.variantB, level: 3 })).toBeVisible();
        for (const caption of lt.dayHeader.states) await expect(block.getByText(caption, { exact: true })).toBeVisible();

        // 1: normal. 1 240 of 2 100 kcal, 59 %, nothing over, nothing unknown
        const normal = page.getByTestId(`day-header-${v}-0`);
        await expect(normal.getByRole('button', { name: /^Kalorijos 1.240 iš 2.100 kcal, 59.%$/ })).toBeVisible();
        await expect(normal.getByTestId('day-header-known')).toHaveCount(0);
        await expect(normal.getByText(/\+\d+\s%/)).toHaveCount(0);

        // 2: near the goal
        const near = page.getByTestId(`day-header-${v}-1`);
        await expect(near.getByRole('button', { name: /^Kalorijos 1.985 iš 2.100 kcal, 95.%$/ })).toBeVisible();
        await expect(near.getByText(/\+\d+\s%/)).toHaveCount(0);

        // 3: over. kcal +12 % and fat +12 %: words AND an icon (and the spoken label says it)
        const over = page.getByTestId(`day-header-${v}-2`);
        for (const m of ['kcal', 'fat']) {
          const line = over.getByTestId(`over-${m}`);
          await expect(line).toBeVisible();
          await expect(line).toHaveText(/^\+12\s%$/);
          await expect(line.locator('svg')).toHaveCount(1);
        }
        await expect(over.getByTestId('over-protein')).toHaveCount(0);
        await expect(over.getByRole('button', { name: /^Kalorijos 2.350 iš 2.100 kcal, viršyta \+12.%$/ })).toBeVisible();
        await expect(over.getByRole('button', { name: /^Riebalai 73 iš 65 g, viršyta \+12.%$/ })).toBeVisible();

        // 4: unknown part: "žinoma 60 %", null macros are "–" with the spoken word "nežinoma", never 0
        const unknown = page.getByTestId(`day-header-${v}-3`);
        await expect(unknown.getByTestId('day-header-known')).toHaveText(lt.dayHeader.known(60));
        await expect(unknown.getByLabel(lt.common.unknown, { exact: true })).toHaveCount(2);
        await expect(unknown.getByText(lt.dayHeader.unknownValue, { exact: true })).toHaveCount(2);
        await expect(unknown.getByRole('button', { name: `${lt.day.protein} nežinoma` })).toBeVisible();
        await expect(unknown.getByRole('button', { name: `${lt.day.fat} nežinoma` })).toBeVisible();
        await expect(unknown.getByRole('button', { name: /^Kalorijos 980 iš 2.100 kcal, 47.%$/ })).toBeVisible();

        // order: kcal, B, R, A (as the current Day writes them)
        const labels = await normal.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')?.split(' ')[0]));
        expect(labels).toEqual(['Kalorijos', 'Baltymai', 'Riebalai', 'Angliavandeniai']);

        // every tile is a button of at least 44 px each way, and 360 px has no sideways scroll
        const small = await block.getByRole('button').evaluateAll((els) =>
          els.map((e) => ({ n: e.getAttribute('aria-label'), r: e.getBoundingClientRect() })).filter((x) => x.r.width < 43.5 || x.r.height < 43.5).map((x) => `${x.n} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`),
        );
        expect(small).toEqual([]);
        const w = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
        expect(w.s).toBeLessThanOrEqual(w.c);

        // the compact block (title + tiles/rings, no caption) stays low
        const heights = await block.locator('[data-testid^="day-header-' + v + '-"]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
        console.log(`variant ${v} ${scheme} heights`, heights.map(Math.round).join(', '));

        // text fits, text is readable (AA 4.5 : 1 for all of it, not only the usual 3 : 1)
        expect(await noTextOverflow(page), 'text does not fit').toEqual([]);
        expect(await readable(page), 'text is hard to read').toEqual([]);
      });

      test(`${v.toUpperCase()}: tapping a tile only shows the note`, async ({ page }) => {
        await open(page);
        const state = page.getByTestId(`day-header-${v}-2`);
        await state.scrollIntoViewIfNeeded();
        await expect(state.getByText(lt.dayHeader.detailsNote)).toHaveCount(0);
        await state.getByRole('button', { name: /^Kalorijos/ }).click();
        await expect(state.getByText(lt.dayHeader.detailsNote)).toBeVisible();
        await expect(page).toHaveURL(/\/dizainas$/);
        expect(await noTextOverflow(page)).toEqual([]);
        expect(await readable(page)).toEqual([]);
      });
    }

    test('screenshots for the owner', async ({ page }) => {
      test.skip(!SHOTS, 'only when UI_SHOT_DIR is set');
      await page.setViewportSize({ width: 360, height: 1700 });
      await open(page);
      for (const v of VARIANTS) {
        const block = page.getByTestId(`day-header-variant-${v}`);
        await block.scrollIntoViewIfNeeded();
        await block.screenshot({ path: `${SHOTS}/${v.toUpperCase()}-${scheme === 'light' ? 'sviesi' : 'tamsi'}.png` });
      }
    });
  });
}
