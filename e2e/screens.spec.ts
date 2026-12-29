import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { fakeSupabase, signIn } from './fake-supabase';
import { expectTabLabelsNotClipped, minFontSize, noTextOverflow } from './helpers';

const tabs = [
  { path: '/', tab: lt.tabs.day, title: lt.day.title },
  { path: '/irasyti', tab: lt.tabs.log, title: lt.log.title },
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

        // All five tabs are visible, not cut off, and the current one is marked.
        for (const t of tabs) {
          const tab = page.getByRole('tab', { name: t.tab });
          await expect(tab).toBeVisible();
          const truncated = await tab
            .getByText(t.tab, { exact: true })
            .evaluate((el) => el.scrollWidth > el.clientWidth);
          expect(truncated, `tab label "${t.tab}" is truncated`).toBe(false);
          // The label must sit fully inside its tab (not clipped at the bottom edge).
          const tabBox = (await tab.boundingBox())!;
          const labelBox = (await tab.getByText(t.tab, { exact: true }).boundingBox())!;
          expect(labelBox.y + labelBox.height, `tab label "${t.tab}" is clipped`).toBeLessThanOrEqual(tabBox.y + tabBox.height + 0.5);
        }
        await expect(page.getByRole('tab', { name: s.tab })).toHaveAttribute('aria-selected', 'true');
        const text = await page.locator('body').innerText();
        expect(text, 'decimal dot instead of comma').not.toMatch(/\d\.\d/);
      });
    }

    test('active tab differs from inactive by icon shape, not only colour', async ({ page }) => {
      await page.goto('/');
      // The tab bar draws a filled and an outline icon layer and fades between them; read the visible one.
      const glyph = (name: string) =>
        page.getByRole('tab', { name }).evaluate((tab) => {
          const icons = Array.from(tab.querySelectorAll<HTMLElement>('div')).filter((d) => d.style.fontFamily.includes('ionicons'));
          const visible = icons.filter((d) => d.parentElement?.parentElement?.style.opacity === '1');
          return visible.map((d) => d.textContent).join('');
        });
      // The icons fade between layers, so wait until the glyph has settled instead of reading it once.
      await expect.poll(() => glyph(lt.tabs.day)).not.toBe('');
      const activeDay = await glyph(lt.tabs.day);
      await page.getByRole('tab', { name: lt.tabs.log }).click();
      await expect(page.getByRole('heading', { name: lt.log.title, level: 1 })).toBeVisible();
      await expect.poll(() => glyph(lt.tabs.day)).not.toBe(activeDay);
      expect(await glyph(lt.tabs.day)).not.toBe('');
    });

    test('bottom navigation opens every screen', async ({ page }) => {
      await page.goto('/');
      for (const s of tabs) {
        await page.getByRole('tab', { name: s.tab }).click();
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
      await page.getByRole('button', { name: `${lt.day.addTo}: ${lt.meals.pietus}` }).click();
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
      await expect(page.getByText(/^Viršyta 120\skcal$/)).toBeVisible();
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
