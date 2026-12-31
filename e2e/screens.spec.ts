import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { fakeSupabase, signIn } from './fake-supabase';
import { expectTabLabelsNotClipped, minFontSize, noTextOverflow } from './helpers';

const tabs = [
  { path: '/', tab: lt.tabs.day, title: lt.day.title },
  { path: '/irasyti', tab: null, title: lt.log.title }, // the centre "+" is an action, not a tab
  { path: '/produktai', tab: lt.tabs.foods, title: lt.foods.title },
  { path: '/pokytis', tab: lt.tabs.trends, title: lt.trends.title },
  { path: '/profilis', tab: lt.tabs.profile, title: lt.profile.title },
] as const;

async function expectNoHorizontalScroll(page: Page) {
  const w = await page.evaluate(() => ({
    client: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(w.client).toBe(360);
  expect(w.scroll).toBeLessThanOrEqual(360);
  expect(w.body).toBeLessThanOrEqual(360);
}

/** Every visible button/link/input is at least 44 px in both directions and inside the 360 px window. */
async function expectTouchTargets(page: Page) {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll<HTMLElement>('[role=button],[role=tab],[role=radio],[role=link],input,textarea').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const label = el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30) || el.tagName;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${label}: ${Math.round(r.width)}×${Math.round(r.height)}`);
      if (r.left < -0.5 || r.right > 360.5) out.push(`${label}: outside window (${Math.round(r.left)}–${Math.round(r.right)})`);
    });
    return out;
  });
  expect(bad, `small or off-screen controls:\n${bad.join('\n')}`).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme });

    for (const s of tabs) {
      test(`${s.title}: 360 px, no sideways scroll, readable text, 44 px controls`, async ({ page }) => {
        await page.goto(s.path);
        await expect(page.getByRole('heading', { name: s.title, level: 1 })).toBeVisible();
        await expectNoHorizontalScroll(page);
        expect(await minFontSize(page)).toBeGreaterThanOrEqual(12);
        await expectTouchTargets(page);
        await expectTabLabelsNotClipped(page);
        // no text spills out of its box or the window (known problems: none found at 360 px in the empty state)
        expect(await noTextOverflow(page)).toEqual([]);

        // All four tabs are visible, not cut off, and the current one is marked.
        for (const t of tabs.filter((x) => x.tab !== null)) {
          const tab = page.getByRole('tab', { name: t.tab! });
          await expect(tab).toBeVisible();
          const truncated = await tab
            .getByText(t.tab!, { exact: true })
            .evaluate((el) => el.scrollWidth > el.clientWidth);
          expect(truncated, `tab label "${t.tab}" is truncated`).toBe(false);
          // The label must sit fully inside its tab (not clipped at the bottom edge).
          const tabBox = (await tab.boundingBox())!;
          const labelBox = (await tab.getByText(t.tab!, { exact: true }).boundingBox())!;
          expect(labelBox.y + labelBox.height, `tab label "${t.tab}" is clipped`).toBeLessThanOrEqual(tabBox.y + tabBox.height + 0.5);
        }
        if (s.tab) await expect(page.getByRole('tab', { name: s.tab })).toHaveAttribute('aria-selected', 'true');
        else for (const t of tabs.filter((x) => x.tab !== null)) await expect(page.getByRole('tab', { name: t.tab!, exact: true })).not.toHaveAttribute('aria-selected', 'true'); // on the log screen no tab is highlighted
        const text = await page.locator('body').innerText();
        expect(text, 'decimal dot instead of comma').not.toMatch(/\d\.\d/);
      });
    }

    test('active tab differs from inactive by a pill and bold text, not only colour', async ({ page }) => {
      await page.goto('/');
      // the active tab: a filled pill behind the icon (a shape) and a heavier label (a weight)
      const look = (name: string) =>
        page.getByRole('tab', { name }).evaluate((tab) => {
          const label = Array.from(tab.querySelectorAll<HTMLElement>('div')).find((d) => d.children.length === 0 && d.textContent?.trim());
          const pill = Array.from(tab.querySelectorAll<HTMLElement>('div')).find((d) => d.querySelector('svg') && d.getBoundingClientRect().width >= 48 && d.getBoundingClientRect().height <= 32);
          // the tab bar draws the pill in both layers and fades one of them: only what is really visible counts
          let opacity = 1;
          for (let e: HTMLElement | null = pill ?? null; e && e !== tab; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
          const bg = pill && opacity > 0.5 ? getComputedStyle(pill).backgroundColor : '';
          return { bg, family: getComputedStyle(label!).fontFamily, filled: bg !== '' && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' };
        });
      await expect.poll(async () => (await look(lt.tabs.day)).filled).toBe(true);
      const active = await look(lt.tabs.day);
      const other = await look(lt.tabs.foods);
      expect(other.filled, JSON.stringify(other)).toBe(false);
      expect(active.family).toContain('SemiBold'); // the heavier Inter; the others use Medium
      expect(other.family).not.toContain('SemiBold');
      await page.getByRole('tab', { name: lt.tabs.foods }).click();
      await expect(page.getByRole('heading', { name: lt.foods.title, level: 1 })).toBeVisible();
      await expect.poll(async () => (await look(lt.tabs.day)).filled).toBe(false);
      expect((await look(lt.tabs.foods)).filled).toBe(true);
    });

    test('bottom navigation opens every screen', async ({ page }) => {
      await page.goto('/');
      for (const s of tabs.filter((x) => x.tab !== null)) {
        await page.getByRole('tab', { name: s.tab! }).click();
        await expect(page.getByRole('heading', { name: s.title, level: 1 })).toBeVisible();
      }
    });

    test('product screen has no tab bar, a pinned log button and Back to the previous screen', async ({ page }) => {
      await page.goto('/produktai');
      await page.getByText('Obuolys').click();
      await expect(page).toHaveURL(/\/produktas\/obuolys/);
      await expect(page.getByRole('heading', { name: 'Obuolys', level: 1 })).toBeVisible();
      await expect(page.getByRole('tab')).toHaveCount(0);

      const button = page.getByRole('button', { name: /Įrašyti į dieną/ });
      await expect(button).toBeVisible();
      const box = (await button.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(740);
      expect(box.y + box.height).toBeGreaterThan(740 - 40); // pinned to the bottom edge
      await expectNoHorizontalScroll(page);
      expect(await minFontSize(page)).toBeGreaterThanOrEqual(12);
      await expectTouchTargets(page);

      await page.getByRole('button', { name: lt.common.back }).click();
      await expect(page).toHaveURL(/\/produktai$/);
      await expect(page.getByRole('heading', { name: lt.foods.title, level: 1 })).toBeVisible();
    });

    test('Back from a product opened via Įrašyti returns to Įrašyti', async ({ page }) => {
      await page.goto('/irasyti');
      await page.getByText('Obuolys').click();
      await expect(page.getByRole('heading', { name: 'Obuolys', level: 1 })).toBeVisible();
      await page.getByRole('button', { name: lt.common.back }).click();
      await expect(page.getByRole('heading', { name: lt.log.title, level: 1 })).toBeVisible();
    });

    test('Back on a directly opened product goes to Produktai', async ({ page }) => {
      await page.goto('/produktas/juoda-duona');
      await page.getByRole('button', { name: lt.common.back }).click();
      await expect(page).toHaveURL(/\/produktai$/);
      await expect(page.getByRole('heading', { name: lt.foods.title, level: 1 })).toBeVisible();
    });

    test('Day "+" opens Įrašyti with that meal selected', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: `${lt.live.addToMeal}: ${lt.meals.pietus}` }).click();
      await expect(page.getByRole('heading', { name: lt.log.title, level: 1 })).toBeVisible();
      await expect(page.getByRole('button', { name: `${lt.log.mealRow}: ${lt.meals.pietus}` })).toBeVisible();
    });

    test('logging shows "Įrašyta" with "Atšaukti"', async ({ page }) => {
      await page.goto('/irasyti');
      await page.getByRole('button', { name: /^Įrašyti: Kiaušinis virtas/ }).click();
      await expect(page.getByText(/Įrašyta: Kiaušinis virtas/)).toBeVisible();
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText(/Įrašyta: Kiaušinis virtas/)).toBeHidden();
    });

    test('forced states work in the sketch build', async ({ page }) => {
      await page.goto('/?busena=klaida');
      await expect(page.getByText(/Kažkas nepavyko/)).toBeVisible();
      await page.goto('/?busena=krauna');
      await expect(page.getByText(lt.states.loading).first()).toBeVisible();
      await page.goto('/?scenarijus=virsyta');
      await expect(page.getByTestId('over-kcal')).toBeVisible(); // the exceeded kcal: an icon and "+N %" under the number
      await page.getByTestId('tile-kcal').click();
      await expect(page.getByText(/^Viršyta 120\skcal$/)).toBeVisible(); // in the details
      await expect(page.getByText(lt.day.goalReached)).toBeVisible();
    });
  });
}

test.describe('page template', () => {
  test('the page language is Lithuanian', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'lt');
  });

  test('the built dist/index.html has lang="lt" and viewport-fit=cover', () => {
    const html = readFileSync('dist/index.html', 'utf8');
    expect(html).toMatch(/<html[^>]*lang="lt"/);
    expect(html).toContain('viewport-fit=cover');
    const prod = readFileSync('dist-prod/index.html', 'utf8');
    expect(prod).toMatch(/<html[^>]*lang="lt"/);
    expect(prod).toContain('viewport-fit=cover');
  });
});

test.describe('published build (sketch switch off)', () => {
  test.use({ baseURL: 'http://localhost:8082' });

  test('ignores ?busena= and ?scenarijus=', async ({ page }) => {
    await fakeSupabase(page);
    await page.goto('/?busena=klaida&scenarijus=virsyta');
    await signIn(page);
    await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
    await expect(page.getByText(/Kažkas nepavyko/)).toHaveCount(0);
    await expect(page.getByText(/^Viršyta/)).toHaveCount(0);
    await expect(page.getByText(lt.live.emptyDayTitle)).toBeVisible();

    await page.goto('/?busena=krauna');
    await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
    await expect(page.getByText(lt.states.loading)).toHaveCount(0);
  });
});
