import { expect, test, type Page } from '@playwright/test';

import { addDays } from '../src/domain/dates';
import { DAY_CARDS_KEY } from '../src/features/diary/day-cards-store';
import { dateLabelShort } from '../src/features/eat/day-label';
import { lt } from '../src/i18n/lt';
import { accountBehaviour, type AccountBehaviour, type MeasurementRow } from './fake-account-server';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { noTextOverflow, textContrastProblems, vilniusDay } from './helpers';

// UI.2 PR 4: "Tvarkyti korteles" (show / hide / order of the optional Day cards, kept on this device), a disabled button that is clearly not the
// active one, one "Naujas receptas", icons instead of text signs, a one-line date in the weight sheet. 360 x 800, light and dark.
test.use({ hasTouch: true });

const TODAY = vilniusDay();
const SHOT_DIR = process.env.UI_SHOT_DIR;
const C = lt.dayCards;

let seq = 0;
const id = (p: string) => {
  seq += 1;
  return `${p}-0000-4000-8000-${String(seq).padStart(12, '0')}`;
};
const entry = (over: Record<string, unknown> = {}) => ({
  id: id('bbbbbbbb'), client_id: id('dddddddd'), batch_id: null, local_date: TODAY, meal: 'pietus', name: 'Bandomasis patiekalas', reference_food_id: FAKE_FOOD_ID(1), confidence: 'verified', note: null,
  grams: 100, portion_label: null, portion_count: null, kcal: '500', protein_g: '30', fat_g: '10', carbs_g: '40', fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null, ...over,
});
const weightRow = (grams: number, day: string): MeasurementRow => ({ id: id('eeeeeeee'), kind: 'weight', amount: grams, local_date: day, measured_at: `${day}T06:00:00.000Z`, client_id: id('ffffffff'), deleted_at: null });

async function start(page: Page, rows: DiaryBehaviour['rows'] = [entry(), entry({ meal: 'pusryciai', name: 'Avižų košė' })], account: Partial<AccountBehaviour> = {}, path = '/') {
  const diary = diaryBehaviour();
  diary.rows.push(...rows);
  await fakeSupabase(page, foodsBehaviour(), diary, photoBehaviour(), accountBehaviour({ measurements: [weightRow(84300, addDays(TODAY, -3))], ...account }));
  await page.goto(path);
  await signIn(page);
  if (path === '/') await expect(page.getByTestId('day-header')).toBeVisible();
  else await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return diary;
}
const readable = async (page: Page) => (await textContrastProblems(page, 4.5)).filter((l) => !l.startsWith('Aa:'));
const shot = async (page: Page, name: string, scheme: string, mode: 'view' | 'bottom' | 'full' = 'view') => {
  if (!SHOT_DIR) return;
  await page.waitForTimeout(600); // sheets slide in
  if (mode === 'bottom') await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('*')).forEach((e) => { if (['auto', 'scroll'].includes(getComputedStyle(e).overflowY)) e.scrollTop = e.scrollHeight; }));
  if (mode === 'full') {
    const extra = await page.evaluate(() => Math.max(0, ...Array.from(document.querySelectorAll<HTMLElement>('*')).filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight - e.clientHeight)));
    await page.setViewportSize({ width: 360, height: 800 + extra });
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: `${SHOT_DIR}/${name}-${scheme === 'light' ? 'sviesi' : 'tamsi'}.png` });
  if (mode === 'full') await page.setViewportSize({ width: 360, height: 800 });
};
// a tile is swapped for its loaded version once the day's records arrive: ask until it has a box
const box = async (page: Page, testId: string) => {
  let b: { x: number; y: number; width: number; height: number } | null = null;
  await expect.poll(async () => (b = await page.getByTestId(testId).boundingBox()) !== null).toBe(true);
  return b!;
};
const top = async (page: Page, testId: string) => (await box(page, testId)).y;
const manage = (page: Page) => page.getByRole('button', { name: C.manage });
const sheet = (page: Page) => page.getByRole('dialog', { name: C.title });
const toggle = (page: Page, name: string) => sheet(page).getByRole('switch', { name });
const openSheet = async (page: Page) => {
  await manage(page).scrollIntoViewIfNeeded();
  await manage(page).click();
  await expect(sheet(page)).toBeVisible();
};
const copyBtn = (page: Page) => page.getByRole('button', { name: lt.copy.copyDay, exact: true });
const moreBtn = (page: Page) => page.getByRole('button', { name: lt.day.more, exact: true });
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), DAY_CARDS_KEY);

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`UI.2 PR 4: kortelės, ${scheme}`, () => {
    test.use({ baseURL: 'http://localhost:8082', colorScheme: scheme, viewport: { width: 360, height: 800 } });

    test('default order: meals, water and weight, more nutrients, day copy, then "Tvarkyti korteles"; button is 44 px', async ({ page }) => {
      await start(page);
      const meals = await top(page, 'tile-water');
      expect(meals).toBeGreaterThan(0);
      await expect(page.getByTestId('tile-weight')).toBeVisible();
      const water = await top(page, 'tile-water');
      const more = (await moreBtn(page).boundingBox())!.y;
      const copy = (await copyBtn(page).boundingBox())!.y;
      const mng = (await manage(page).boundingBox())!;
      expect(water).toBeLessThan(more);
      expect(more).toBeLessThan(copy);
      expect(copy).toBeLessThan(mng.y);
      expect(mng.height).toBeGreaterThanOrEqual(44);
      expect(await top(page, 'tile-water')).toBe(await top(page, 'tile-weight')); // one row
      // the meals come first
      expect((await page.getByText(lt.meals.pietus, { exact: true }).first().boundingBox())!.y).toBeLessThan(water);
      await manage(page).scrollIntoViewIfNeeded();
      expect(await readable(page)).toEqual([]);
      expect(await noTextOverflow(page)).toEqual([]);
      await shot(page, 'Kortos-diena-apacia', scheme, 'bottom');
    });

    test('the sheet: one row per card, show / hide as words and icon, ▲ ▼ with names, disabled at the ends, 44 px, keyboard', async ({ page }) => {
      await start(page);
      await openSheet(page);
      await expect(sheet(page).getByText(C.hint)).toBeVisible();
      for (const n of Object.values(C.names)) await expect(toggle(page, n)).toBeVisible();
      await expect(sheet(page).getByRole('switch')).toHaveCount(4);
      await expect(toggle(page, C.names.water)).toHaveAttribute('aria-checked', 'true');
      await expect(sheet(page).getByText(C.shown, { exact: true })).toHaveCount(4);
      // ▲ of the first and ▼ of the last are disabled
      await expect(sheet(page).getByRole('button', { name: C.up(C.names.water) })).toBeDisabled();
      await expect(sheet(page).getByRole('button', { name: C.down(C.names.copyDay) })).toBeDisabled();
      await expect(sheet(page).getByRole('button', { name: C.down(C.names.water) })).toBeEnabled();
      const small = await sheet(page).locator('[role=button],[role=switch]').evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return b.height < 43.5 || b.width < 43.5 ? `${e.getAttribute('aria-label')}: ${Math.round(b.width)}x${Math.round(b.height)}` : ''; }).filter(Boolean));
      expect(small).toEqual([]);
      await expect(sheet(page).getByRole('button', { name: C.reset })).toBeVisible();
      expect(await readable(page)).toEqual([]);
      expect(await noTextOverflow(page)).toEqual([]);
      await shot(page, 'Kortos-tvarkyti-lapas', scheme);
      // keyboard: Tab reaches the first switch, Enter hides it, Escape closes
      await toggle(page, C.names.water).focus();
      await page.keyboard.press('Enter');
      await expect(toggle(page, C.names.water)).toHaveAttribute('aria-checked', 'false');
      await expect(sheet(page).getByText(C.hiddenState, { exact: true })).toHaveCount(1);
      await page.keyboard.press('Tab'); // the water's ▲ is disabled (first card), so the next stop is its ▼
      await expect(sheet(page).getByRole('button', { name: C.down(C.names.water) })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toHaveCount(0);
      await expect(page.getByTestId('tile-water')).toHaveCount(0);
      await expect(page.getByTestId('tile-weight')).toBeVisible();
    });

    test('hide water: it is gone, stays gone after a reload, and the weight tile stays; the choice is on this device', async ({ page }) => {
      await start(page);
      await openSheet(page);
      await toggle(page, C.names.water).click();
      await sheet(page).getByRole('button', { name: lt.common.close, exact: true }).click();
      await expect(page.getByTestId('tile-water')).toHaveCount(0);
      expect(JSON.parse((await stored(page)) as string)).toEqual({ order: ['water', 'weight', 'more', 'copyDay'], hidden: ['water'] });
      await page.reload();
      await expect(page.getByTestId('day-header')).toBeVisible();
      await expect(page.getByTestId('tile-weight')).toBeVisible();
      await expect(page.getByTestId('tile-water')).toHaveCount(0);
      // the weight tile alone is a full-width tile and nothing overflows
      expect((await box(page, 'tile-weight')).width).toBeGreaterThan(300);
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
      await manage(page).scrollIntoViewIfNeeded();
      await shot(page, 'Kortos-paslepta-kortele', scheme, 'bottom');
    });

    test('reorder: copy the day moved above the water persists after a reload; reset restores the default', async ({ page }) => {
      await start(page);
      await openSheet(page);
      for (const n of [1, 2, 3]) {
        await sheet(page).getByRole('button', { name: C.up(C.names.copyDay) }).click();
        if (n < 3) await expect(sheet(page).getByRole('button', { name: C.up(C.names.copyDay) })).toBeEnabled();
      }
      await expect(sheet(page).getByRole('button', { name: C.up(C.names.copyDay) })).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toHaveCount(0);
      const order = async () => (await copyBtn(page).boundingBox())!.y < (await top(page, 'tile-water'));
      expect(await order()).toBe(true);
      expect((await moreBtn(page).boundingBox())!.y).toBeGreaterThan(await top(page, 'tile-water'));
      await page.reload();
      await expect(page.getByTestId('day-header')).toBeVisible();
      expect(await order()).toBe(true);
      expect(await noTextOverflow(page)).toEqual([]);
      await manage(page).scrollIntoViewIfNeeded();
      await shot(page, 'Kortos-pakeista-tvarka', scheme, 'bottom');
      // reset
      await openSheet(page);
      await toggle(page, C.names.more).click();
      await sheet(page).getByRole('button', { name: C.reset }).click();
      await expect(toggle(page, C.names.more)).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('Escape');
      expect(await order()).toBe(false);
      await expect(moreBtn(page)).toBeVisible();
      expect(JSON.parse((await stored(page)) as string)).toEqual({ order: ['water', 'weight', 'more', 'copyDay'], hidden: [] });
    });

    test('water and weight apart: with another card between them each is a full-width tile', async ({ page }) => {
      await start(page);
      await openSheet(page);
      await sheet(page).getByRole('button', { name: C.down(C.names.water) }).click(); // weight, water, more, copy
      await sheet(page).getByRole('button', { name: C.down(C.names.water) }).click(); // weight, more, water, copy
      await page.keyboard.press('Escape');
      const w = await box(page, 'tile-water');
      const k = await box(page, 'tile-weight');
      expect(w!.width).toBeGreaterThan(300);
      expect(k!.width).toBeGreaterThan(300);
      expect(k!.y).toBeLessThan(w!.y);
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
    });

    test('an important warning cannot be hidden: not in the list, and with every card hidden the Day keeps its header, meals, buttons, "no goal" note and the manage button', async ({ page }) => {
      await start(page, [entry({ confidence: 'unclear' })], { targets: [] });
      await openSheet(page);
      for (const n of Object.values(C.names)) await toggle(page, n).click();
      await expect(sheet(page).getByText(C.hiddenState, { exact: true })).toHaveCount(4);
      // nothing about warnings or the goal note is in the list
      await expect(sheet(page).getByText(lt.goals.unsetTitle)).toHaveCount(0);
      await expect(sheet(page).getByRole('switch')).toHaveCount(4);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('tile-water')).toHaveCount(0);
      await expect(page.getByTestId('tile-weight')).toHaveCount(0);
      await expect(moreBtn(page)).toHaveCount(0);
      await expect(copyBtn(page)).toHaveCount(0);
      await expect(page.getByTestId('day-header')).toBeVisible();
      await expect(page.getByText(lt.goals.unsetTitle)).toBeVisible();
      await expect(page.getByRole('button', { name: lt.photo.button })).toBeVisible();
      await expect(page.getByText(lt.meals.pietus, { exact: true }).first()).toBeVisible();
      await expect(manage(page)).toBeVisible();
    });

    test('garbage in storage falls back to the default order, nothing hidden', async ({ page }) => {
      await page.addInitScript((k) => localStorage.setItem(k, '{"order":["copyDay","zzz","copyDay"],"hidden":["nope"]}'), DAY_CARDS_KEY);
      await start(page);
      await expect(page.getByTestId('tile-water')).toBeVisible();
      await expect(moreBtn(page)).toBeVisible();
      await expect(copyBtn(page)).toBeVisible();
    });

    test('weight sheet: the date is on ONE line (short form) with the full date as its name, for every day of the year, and no overflow', async ({ page }) => {
      await start(page);
      await expect(page.getByTestId('tile-weight')).toContainText('84,3');
      await page.getByTestId('tile-weight').click();
      const bar = page.getByRole('toolbar', { name: lt.weight.dayLabel });
      await expect(bar).toBeVisible();
      const label = bar.locator('[dir]').first();
      await expect(label).toHaveText(dateLabelShort(TODAY));
      await expect(label).toHaveAttribute('aria-label', /d\.$/);
      const labels = Array.from({ length: 366 }, (_, i) => dateLabelShort(addDays(TODAY, -i)));
      const bad = await label.evaluate((el, all) => {
        const out: string[] = [];
        const lineH = parseFloat(getComputedStyle(el).lineHeight) || 20;
        for (const text of all) {
          el.textContent = text;
          if (el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().height > lineH * 1.5) out.push(`${text}: ${el.scrollWidth} > ${el.clientWidth}, height ${Math.round(el.getBoundingClientRect().height)}`);
        }
        el.textContent = all[0];
        return out;
      }, labels);
      expect(bad).toEqual([]);
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
      await shot(page, 'Kortos-svoris-lapas', scheme);
    });

    test('a disabled button is a grey dashed one with 4.5 : 1 letters, clearly not the lime active one', async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('eat.photo-consent.v2', 'yes'));
      await start(page, [], {}, '/tekstas');
      const send = page.getByRole('button', { name: lt.text.send });
      await expect(send).toBeDisabled();
      const look = (el: Element) => {
        const lum = (rgb: number[]) => { const f = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]); };
        const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
        const bs = getComputedStyle(el);
        const label = getComputedStyle(el.querySelector('div[dir], span') ?? el);
        const [a, b] = [lum(rgb(label.color)), lum(rgb(bs.backgroundColor))].sort((x, y) => y - x);
        return { ratio: (a + 0.05) / (b + 0.05), bg: bs.backgroundColor, border: bs.borderTopStyle, opacity: bs.opacity };
      };
      const off = await send.evaluate(look);
      expect(off.ratio).toBeGreaterThanOrEqual(4.5);
      expect(off.border).toBe('dashed');
      expect(off.opacity).toBe('1');
      await page.getByLabel(lt.text.label).fill('kiaušinis');
      await expect(send).toBeEnabled();
      const on = await send.evaluate(look);
      expect(on.bg).not.toBe(off.bg);
      expect(on.border).not.toBe('dashed');
      expect(on.ratio).toBeGreaterThanOrEqual(4.5);
      expect(off.bg).not.toMatch(/200, 240, 49/); // never the lime
      await page.getByLabel(lt.text.label).fill('');
      await expect(send).toBeDisabled();
      await shot(page, 'Kortos-mygtukas-neaktyvus', scheme);
      await page.getByLabel(lt.text.label).fill('kiaušinis');
      await shot(page, 'Kortos-mygtukas-aktyvus', scheme);
    });

    test('recipes: ONE "Naujas receptas" in the empty state; a list keeps its one at the top', async ({ page }) => {
      const diary = await start(page, [], {}, '/receptai');
      await expect(page.getByText(lt.recipes.emptyTitle)).toBeVisible();
      await expect(page.getByRole('button', { name: lt.recipes.add, exact: true })).toHaveCount(1);
      expect(await readable(page)).toEqual([]);
      expect(await noTextOverflow(page)).toEqual([]);
      await shot(page, 'Kortos-receptai-tuscia', scheme);
      diary.recipes.push({ id: id('99999999'), name: 'Bandomasis troškinys', servings: 2, final_weight_g: null, weighed: false, note: null, deleted_at: null });
      await page.reload();
      await expect(page.getByText('Bandomasis troškinys')).toBeVisible();
      await expect(page.getByRole('button', { name: lt.recipes.add, exact: true })).toHaveCount(1);
      await expect(page.getByText(lt.recipes.emptyTitle)).toHaveCount(0);
    });
  });
}

test.describe('UI.2 PR 4: the sketch Day is the same screen', () => {
  test.use({ baseURL: 'http://localhost:8081', viewport: { width: 360, height: 800 } });
  test('the sketch build manages the same cards', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('day-header')).toBeVisible();
    await expect(manage(page)).toBeVisible();
    await openSheet(page);
    await expect(sheet(page).getByRole('switch')).toHaveCount(4);
    await toggle(page, C.names.water).click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tile-water')).toHaveCount(0);
  });
});
