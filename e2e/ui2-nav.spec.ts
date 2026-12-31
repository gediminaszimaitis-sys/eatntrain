import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { expectTabLabelsNotClipped, noTextOverflow, openLog, textContrastProblems } from './helpers';

// UI.2 PR 3a: four tabs and the centre "+" (an action, not a tab); a close button on the log screen; phone "Back".
// 360 x 800, light and dark, the sketch build (made-up data).
test.use({ viewport: { width: 360, height: 800 } });

const MORNING = new Date('2026-12-16T06:00:00Z'); // 08:00 in Vilnius: the meal for the time of day is Pusryčiai
const YESTERDAY = '2026-12-15';
const SHOT_DIR = process.env.UI_SHOT_DIR;

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const plus = (page: Page) => page.getByTestId('tab-plus');
const close = (page: Page) => page.getByRole('button', { name: lt.common.close });
const logHeading = (page: Page) => page.getByRole('heading', { name: lt.log.title, level: 1 });
const dayHeading = (page: Page) => page.getByRole('heading', { name: lt.day.title, level: 1 });
const mealLine = (page: Page, meal: string) => page.getByText(`${lt.log.mealRow}: ${meal}`);
const shot = async (page: Page, name: string, scheme: string) => {
  if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/Navigacija-${name}-${scheme === 'light' ? 'sviesi' : 'tamsi'}.png` });
};

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`navigation, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    test.beforeEach(async ({ page }) => {
      await page.clock.setFixedTime(MORNING);
    });

    test('bar: four tabs and the centre "+" fit 360 px; "+" is a round button, never selected', async ({ page }) => {
      await page.goto('/');
      await expect(dayHeading(page)).toBeVisible();
      const names = [lt.tabs.day, lt.tabs.foods, lt.tabs.trends, lt.tabs.profile];
      await expect(page.getByRole('tab')).toHaveCount(4);
      await expect(page.getByRole('tab', { name: lt.log.title, exact: true })).toHaveCount(0); // no "Įrašyti" tab any more
      const boxes = [];
      for (const n of names) {
        const t = tab(page, n);
        await expect(t).toBeVisible();
        const label = t.getByText(n, { exact: true });
        expect(await label.evaluate((el) => el.scrollWidth > el.clientWidth), `${n} truncated`).toBe(false);
        boxes.push((await t.boundingBox())!);
      }
      const p = plus(page);
      await expect(p).toBeVisible();
      await expect(p).toHaveAttribute('role', 'button');
      await expect(page.getByRole('button', { name: lt.tabs.newEntry, exact: true }).and(p)).toHaveCount(1);
      const pb = (await p.boundingBox())!;
      expect(pb.width).toBeGreaterThanOrEqual(56);
      expect(pb.height).toBeGreaterThanOrEqual(56);
      expect(Math.abs(pb.x + pb.width / 2 - 180)).toBeLessThanOrEqual(1); // in the middle of the bar
      // order: Diena, Produktai, "+", Pokytis, Profilis, left to right, nothing overlapping
      const xs = [boxes[0], boxes[1], pb, boxes[2], boxes[3]];
      for (let i = 1; i < xs.length; i++) expect(xs[i].x).toBeGreaterThanOrEqual(xs[i - 1].x + xs[i - 1].width - 0.5);
      expect(pb.y + pb.height).toBeLessThanOrEqual(800);
      // it is an action: it is never marked as selected or current, and has no tab label
      for (const attr of ['aria-selected', 'aria-current']) {
        const v = await p.getAttribute(attr);
        expect(v === null || v === 'false', attr).toBe(true);
      }
      expect(await p.innerText()).toBe('');
      // a shape, not only a colour: round and bigger than the 52 x 28 pill of the tabs
      const radius = await p.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
      expect(radius).toBeGreaterThanOrEqual(28);
      // the icon is readable on the button (>= 3:1)
      const [fg, bg] = await p.evaluate((el) => [getComputedStyle(el.querySelector('svg')!).stroke, getComputedStyle(el).backgroundColor]);
      const lum = (c: string) => {
        const [r, g, b] = c.match(/[\d.]+/g)!.slice(0, 3).map((x) => {
          const v = Number(x) / 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      expect((hi + 0.05) / (lo + 0.05), `icon ${fg} on ${bg}`).toBeGreaterThanOrEqual(3);

      await expectTabLabelsNotClipped(page);
      expect(await noTextOverflow(page)).toEqual([]);
      expect((await textContrastProblems(page, 4.5)).filter((l) => !l.startsWith('Aa:'))).toEqual([]);
      await shot(page, 'diena', scheme);
    });

    test('Produktai and Profilis show the bar too; switching tabs works and marks the current tab', async ({ page }) => {
      await page.goto('/');
      for (const [name, heading] of [[lt.tabs.foods, lt.foods.title], [lt.tabs.trends, lt.trends.title], [lt.tabs.profile, lt.profile.title], [lt.tabs.day, lt.day.title]] as const) {
        await tab(page, name).click();
        await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
        await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
        await expect(plus(page)).toBeVisible();
        if (name === lt.tabs.foods) await shot(page, 'produktai', scheme);
      }
    });

    test('"+" opens the log from today and the meal for the time, and forgets an old day and meal', async ({ page }) => {
      await page.goto(`/irasyti?valgis=vakariene&diena=${YESTERDAY}`);
      await expect(mealLine(page, lt.meals.vakariene)).toBeVisible();
      await expect(page.getByTestId('day-banner').filter({ visible: true })).toBeVisible();
      await plus(page).click();
      await expect(page).not.toHaveURL(/diena=|valgis=/);
      await expect(mealLine(page, lt.meals.pusryciai)).toBeVisible();
      await expect(page.getByTestId('day-banner').filter({ visible: true })).toHaveCount(0);
      // no tab is highlighted on the log screen, and "+" is not selected
      for (const n of [lt.tabs.day, lt.tabs.foods, lt.tabs.trends, lt.tabs.profile]) await expect(tab(page, n)).not.toHaveAttribute('aria-selected', 'true');
      await expect(plus(page)).not.toHaveAttribute('aria-selected', 'true');
    });

    test('log screen: a clear "Uždaryti" (>= 44 px) returns to Diena', async ({ page }) => {
      await page.goto('/');
      await openLog(page);
      const c = close(page);
      await expect(c).toBeVisible();
      const box = (await c.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(await noTextOverflow(page)).toEqual([]);
      expect((await textContrastProblems(page, 4.5)).filter((l) => !l.startsWith('Aa:'))).toEqual([]);
      await shot(page, 'irasyti', scheme);
      await c.click();
      await expect(dayHeading(page)).toBeVisible();
      await expect(tab(page, lt.tabs.day)).toHaveAttribute('aria-selected', 'true');
    });

    test('close returns to the tab the log was opened from (Produktai)', async ({ page }) => {
      await page.goto('/');
      await tab(page, lt.tabs.foods).click();
      await expect(page.getByRole('heading', { name: lt.foods.title, level: 1 })).toBeVisible();
      await openLog(page);
      await close(page).click();
      await expect(page.getByRole('heading', { name: lt.foods.title, level: 1 })).toBeVisible();
      await expect(tab(page, lt.tabs.foods)).toHaveAttribute('aria-selected', 'true');
      await expect(page).toHaveURL(/\/produktai$/);
    });

    test('close from a meal "+" (with meal and day in the link) returns to Diena', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: lt.day.prev }).click();
      await page.getByRole('button', { name: `${lt.live.addToMeal}: ${lt.meals.uzkandziai}` }).click();
      await expect(logHeading(page)).toBeVisible();
      await expect(mealLine(page, lt.meals.uzkandziai)).toBeVisible();
      await close(page).click();
      await expect(dayHeading(page)).toBeVisible();
      await expect(tab(page, lt.tabs.day)).toHaveAttribute('aria-selected', 'true');
    });

    test('browser Back from the log returns to the previous screen, not out of the app', async ({ page }) => {
      await page.goto('/');
      await tab(page, lt.tabs.foods).click();
      await openLog(page);
      await page.goBack();
      await expect(page.getByRole('heading', { name: lt.foods.title, level: 1 })).toBeVisible();
      await expect(page).toHaveURL(/\/produktai$/);
      await page.goBack();
      await expect(dayHeading(page)).toBeVisible();
    });

    test('a directly opened /irasyti: close goes to Diena', async ({ page }) => {
      await page.goto('/irasyti');
      await expect(logHeading(page)).toBeVisible();
      await close(page).click();
      await expect(dayHeading(page)).toBeVisible();
      await expect(page).not.toHaveURL(/irasyti/);
    });
  });
}
