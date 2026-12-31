import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { accountBehaviour, type AccountBehaviour } from './fake-account-server';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { closeDayDetails, noTextOverflow, openDayDetails, textContrastProblems, vilniusDay } from './helpers';

// UI.2 PR 2: the real Diena with the compact header (kcal tile + three rings), the "Detalės" sheet and day swiping.
// 360 x 800, light and dark, a made-up server behind the published build. Swiping is tried with REAL touch events (Chrome DevTools
// Protocol Input.dispatchTouchEvent), not with mouse drags.
test.use({ baseURL: 'http://localhost:8082', hasTouch: true });

const TODAY = vilniusDay();
const YESTERDAY = vilniusDay(1);
const SHOT_DIR = process.env.UI_SHOT_DIR;
// the day in the last 14 months whose short date ("Penkt., rugpjūčio 28 d.") is the longest: the worst case for the one-line row
const shortLabel = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${lt.weekdaysShort[d.getUTCDay()]}, ${lt.monthsGenitive[d.getUTCMonth()]} ${d.getUTCDate()} d.`;
};
const LONGEST = Array.from({ length: 430 }, (_, i) => vilniusDay(i + 2)).reduce((a, b) => (shortLabel(b).length > shortLabel(a).length ? b : a));

let seq = 0;
function entry(day: string, over: Record<string, unknown> = {}) {
  seq += 1;
  return {
    id: `bbbbbbbb-0000-4000-8000-${String(seq).padStart(12, '0')}`, client_id: `dddddddd-0000-4000-8000-${String(seq).padStart(12, '0')}`, batch_id: null, local_date: day, meal: 'pietus',
    name: 'Bandomasis patiekalas', reference_food_id: FAKE_FOOD_ID(1), confidence: 'verified', note: null, grams: 100, portion_label: null, portion_count: null,
    kcal: '500', protein_g: '30', fat_g: '10', carbs_g: '40', fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null, ...over,
  };
}

/** A normal day: 3 entries, 1 500 of 2 300 kcal. The made-up goal is 2 300 kcal, B 150 g, R 75 g, A 250 g (the default of the fake server). */
const normalDay = (day = TODAY) => [
  entry(day, { meal: 'pusryciai', name: 'Avižų košė', kcal: '400', protein_g: '14', fat_g: '8', carbs_g: '60' }),
  entry(day, { meal: 'pietus', name: 'Vištienos sriuba', kcal: '600', protein_g: '40', fat_g: '15', carbs_g: '50' }),
  entry(day, { meal: 'vakariene', name: 'Makaronai su daržovėmis', kcal: '500', protein_g: '16', fat_g: '12', carbs_g: '80' }),
];

async function start(page: Page, rows: DiaryBehaviour['rows'], account: Partial<AccountBehaviour> = {}, path = '/') {
  const diary = diaryBehaviour();
  diary.rows.push(...rows);
  await fakeSupabase(page, foodsBehaviour(), diary, undefined, accountBehaviour(account));
  await page.goto(path);
  await signIn(page);
  await expect(page.getByTestId('swipe-surface')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return diary;
}

type P = { x: number; y: number };
/** A finger: down at `from`, moves in small steps to `to`, up. Real touch events from the browser's own input pipeline. */
async function finger(page: Page, from: P, to: P, steps = 10) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
const swipeRight = (page: Page, y = 330, x = 80) => finger(page, { x, y }, { x: x + 150, y });
const swipeLeft = (page: Page, y = 330, x = 280) => finger(page, { x, y }, { x: x - 150, y });
const dayParam = (page: Page) => new URL(page.url()).searchParams.get('diena');
const scrollTop = (page: Page) =>
  page.evaluate(() => Math.max(0, ...Array.from(document.querySelectorAll<HTMLElement>('*')).filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY)).map((e) => e.scrollTop)));
const tabBarTop = async (page: Page) => (await page.getByRole('tab', { name: lt.tabs.day }).boundingBox())!.y;
const readable = async (page: Page) => (await textContrastProblems(page, 4.5)).filter((l) => !l.startsWith('Aa:'));

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`UI.2 Diena, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 800 } });

    test('header: a normal day shows the real totals against the goal; no old big ring on the page', async ({ page }) => {
      await start(page, normalDay());
      await expect(page.getByRole('button', { name: /^Kalorijos 1.500 iš 2.300 kcal, 65.%$/ })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Baltymai 70 iš 150 g, 47.%$/ })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Riebalai 35 iš 75 g, 47.%$/ })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Angliavandeniai 190 iš 250 g, 76.%$/ })).toBeVisible();
      await expect(page.getByTestId('day-header-known')).toHaveCount(0);
      // the big ring and the words ("Liko ...") live in the sheet now
      await expect(page.getByTestId('day-kcal-ring')).toHaveCount(0);
      await expect(page.getByText(/Liko\s800/)).toHaveCount(0);
      // order: kcal, B, R, A; each tile is a button of at least 44 px
      const boxes = await page.getByTestId('day-header').getByRole('button').evaluateAll((els) => els.map((e) => ({ n: e.getAttribute('aria-label')?.split(' ')[0], r: e.getBoundingClientRect() })));
      expect(boxes.map((b) => b.n)).toEqual(['Kalorijos', 'Baltymai', 'Riebalai', 'Angliavandeniai']);
      for (const b of boxes) expect(Math.min(b.r.width, b.r.height), b.n ?? '').toBeGreaterThanOrEqual(43.5);
      // the header is compact: at most ~130 px tall
      const h = (await page.getByTestId('day-header').boundingBox())!.height;
      console.log(`day header height ${scheme}`, Math.round(h));
      expect(h).toBeLessThanOrEqual(135);
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
    });

    test('header: over the goal says +% with an icon; an unknown part says "žinoma N %" and shows – instead of 0', async ({ page }) => {
      // 2 530 of 2 300 kcal = +10 %
      await start(page, [entry(TODAY, { meal: 'pusryciai', kcal: '2530', protein_g: '100', fat_g: '30', carbs_g: '200' })]);
      const kcal = page.getByTestId('over-kcal');
      await expect(kcal).toHaveText(/^\+10\s%$/);
      await expect(kcal.locator('svg')).toHaveCount(1);
      await expect(page.getByRole('button', { name: /^Kalorijos 2.530 iš 2.300 kcal, viršyta \+10.%$/ })).toBeVisible();
      await expect(page.getByTestId('over-protein')).toHaveCount(0);
      expect(await readable(page)).toEqual([]);
    });

    test('header: a part of the day is unknown', async ({ page }) => {
      await start(page, [
        entry(TODAY, { meal: 'pusryciai', name: 'Be vertės', kcal: null, protein_g: null, fat_g: null, carbs_g: null, confidence: 'unclear' }),
        entry(TODAY, { meal: 'pietus', kcal: '700', protein_g: null, fat_g: null }),
      ]);
      await expect(page.getByTestId('day-header-known')).toHaveText(lt.dayHeader.known(50));
      await expect(page.getByRole('button', { name: `${lt.day.protein} nežinoma` })).toBeVisible();
      await expect(page.getByRole('button', { name: `${lt.day.fat} nežinoma` })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Kalorijos 700 iš 2.300 kcal, 30.%$/ })).toBeVisible();
      await expect(page.getByTestId('tile-protein').getByText(lt.dayHeader.unknownValue, { exact: true })).toBeVisible();
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
    });

    test('header: an empty day is a real 0 and keeps its empty state', async ({ page }) => {
      await start(page, []);
      await expect(page.getByText(lt.live.emptyDayTitle)).toBeVisible();
      await expect(page.getByRole('button', { name: /^Kalorijos 0 iš 2.300 kcal, 0.%$/ })).toBeVisible();
      await expect(page.getByTestId('day-header-known')).toHaveCount(0);
      expect(await readable(page)).toEqual([]);
    });

    test('header: with no goal set the numbers have no target and the note about setting one stays', async ({ page }) => {
      await start(page, normalDay(), { targets: [] });
      await expect(page.getByText(lt.goals.unsetTitle)).toBeVisible();
      await expect(page.getByRole('button', { name: /^Kalorijos 1.500 kcal, be tikslo$/ })).toBeVisible();
      expect(await readable(page)).toEqual([]);
    });

    test('a tap on the kcal tile or a ring opens "Detalės": the big ring, B / R / A bars, what is left, the sums; it closes by ✕, backdrop and Escape', async ({ page }) => {
      await start(page, normalDay());
      await openDayDetails(page);
      const sheet = page.getByRole('dialog', { name: lt.dayHeader.detailsTitle });
      await expect(sheet.getByRole('heading', { name: lt.dayHeader.detailsTitle, level: 2 })).toBeVisible();
      const ring = sheet.getByRole('progressbar', { name: /iš .* kcal/ });
      expect(Math.round((await ring.boundingBox())!.width)).toBe(140);
      for (const w of [lt.day.protein, lt.day.fat, lt.day.carbs]) await expect(sheet.getByRole('progressbar', { name: new RegExp(`^${w} `) })).toBeVisible();
      await expect(sheet.getByText(/^Liko\s800/)).toBeVisible();
      await expect(sheet.getByText(lt.goals.eatenOf(`1\u202f500\u00a0kcal`, `2\u202f300\u00a0kcal`))).toBeVisible();
      await expect(sheet.getByRole('heading', { name: lt.live.sumsTitle })).toBeVisible();
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
      if (SHOT_DIR) {
        await page.waitForTimeout(700); // the sheet slides up
        await page.screenshot({ path: `${SHOT_DIR}/diena-detales-${scheme}.png` });
      }

      // ✕
      await sheet.getByRole('button', { name: lt.common.close }).click();
      await expect(sheet).toHaveCount(0);
      // a ring opens it too; backdrop closes
      await page.getByTestId('tile-protein').click();
      await expect(sheet).toBeVisible();
      await page.getByTestId('sheet-backdrop').click({ position: { x: 180, y: 20 } });
      await expect(sheet).toHaveCount(0);
      // Escape
      await page.getByTestId('tile-fat').click();
      await expect(sheet).toBeVisible();
      await closeDayDetails(page);
      // the focus is back on the page: the kcal tile can be used again
      await openDayDetails(page);
      await closeDayDetails(page);
    });

    test('details of an over-target day and of an incomplete day keep every note the old header had', async ({ page }) => {
      await start(page, [
        entry(TODAY, { meal: 'pusryciai', kcal: '2530', protein_g: '100', fat_g: '30', carbs_g: '200' }),
        entry(TODAY, { meal: 'pietus', name: 'Sudėtinis užkandis', reference_food_id: null, confidence: 'unclear', kcal: '350', protein_g: null }),
        entry(TODAY, { meal: 'vakariene', name: 'Be kalorijų', confidence: 'unclear', kcal: null, protein_g: null }),
      ]);
      await openDayDetails(page);
      const sheet = page.getByRole('dialog');
      await expect(sheet.getByText(/^Viršyta\s580/)).toBeVisible();
      await expect(sheet.getByText(/Skaičius nepilnas: 1 iš 3 įrašų kalorijų neturi/)).toBeVisible();
      await expect(sheet.getByText(/Skaičius nepilnas: 2 iš 3 įrašų baltymų neturi/)).toBeVisible();
      await expect(sheet.getByText(/Į sumą įskaityta „Neaišku“: 350.*1 įrašas/)).toBeVisible();
      await expect(sheet.getByText(lt.live.unverifiedUnknown(1), { exact: false })).toBeVisible();
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
    });

    test('details: a B / R / A row over its goal says so with an icon and "+27 %", not by colour alone; the rows under the goal do not', async ({ page }) => {
      // fat 95 of 75 g = +27 %, protein 100 of 150 and carbs 200 of 250 are under the goal
      await start(page, [entry(TODAY, { meal: 'pusryciai', kcal: '1500', protein_g: '100', fat_g: '95', carbs_g: '200' })]);
      await openDayDetails(page);
      const sheet = page.getByRole('dialog', { name: lt.dayHeader.detailsTitle });
      const over = sheet.getByTestId('macro-over-fat');
      await expect(over).toBeVisible();
      await expect(over).toHaveText(/^\+27\s%$/);
      await expect(over.locator('svg')).toHaveCount(1);
      await expect(sheet.getByTestId('macro-over-protein')).toHaveCount(0);
      await expect(sheet.getByTestId('macro-over-carbs')).toHaveCount(0);
      await expect(sheet.getByRole('progressbar', { name: /^Riebalai 95.\/.75.g, viršyta \+27.%$/ })).toBeVisible();
      await expect(sheet.getByRole('progressbar', { name: /^Baltymai 100.\/.150.g$/ })).toBeVisible();
      await page.waitForTimeout(600);
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
    });

    for (const [name, day] of [['yesterday', YESTERDAY], ['the day with the longest short date', LONGEST]] as const) {
      test(`the date row of a day that is not today (${name}): ONE line "‹ date ›" with the arrows, and a small "Šiandien" under it`, async ({ page }) => {
        await start(page, [entry(day, { name: 'Senas įrašas' })], {}, `/?diena=${day}`);
        await expect(page.getByText('Senas įrašas')).toBeVisible();
        const prev = (await page.getByRole('button', { name: lt.day.prev }).boundingBox())!;
        const next = (await page.getByRole('button', { name: lt.day.next }).boundingBox())!;
        const dateEl = page.getByText(/^[A-ZĄČĘĖĮŠŲŪŽ][a-ząčęėįšųūž]+\., \S+ \d+\sd\.$/);
        const date = (await dateEl.boundingBox())!;
        const today = (await page.getByTestId('day-today').boundingBox())!;
        console.log(`${scheme} ${day}: ${await dateEl.textContent()} width ${Math.round(date.width)}, row y ${Math.round(prev.y)}, today y ${Math.round(today.y)}`);
        // one line: the date sits between the arrows, centred on the same row
        expect(date.x).toBeGreaterThan(prev.x + prev.width - 1);
        expect(date.x + date.width).toBeLessThan(next.x + 1);
        expect(Math.abs(date.y + date.height / 2 - (prev.y + prev.height / 2))).toBeLessThan(6);
        expect(date.height).toBeLessThan(30);
        // "Šiandien" is on its own line, under the row; every control has at least 44 px
        expect(today.y).toBeGreaterThanOrEqual(prev.y + prev.height - 1);
        expect(Math.min(prev.width, prev.height, next.width, next.height, today.width, today.height)).toBeGreaterThanOrEqual(43.5);
        const w = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
        expect(w.s).toBeLessThanOrEqual(w.c);
        expect(await noTextOverflow(page)).toEqual([]);
        expect(await readable(page)).toEqual([]);
        if (SHOT_DIR && day === YESTERDAY) await page.screenshot({ path: `${SHOT_DIR}/diena-kita-diena-${scheme}.png` });
        // the arrow and "Šiandien" still work
        if (day === YESTERDAY) {
          await page.getByTestId('day-today').click();
          await expect.poll(() => dayParam(page)).toBeNull();
        } else {
          await page.getByRole('button', { name: lt.day.next }).click();
          await expect.poll(() => dayParam(page)).not.toBe(day);
          await page.getByTestId('day-today').click();
          await expect.poll(() => dayParam(page)).toBeNull();
        }
      });
    }

    test('the entries are visible without scrolling (long product names too)', async ({ page }) => {
      const rows = normalDay();
      rows[0].name = 'Labai ilgas produkto pavadinimas su daug žodžių, kad eilutė lūžtų į dvi eilutes';
      await start(page, rows);
      const first = page.getByLabel(`${lt.live.editEntry}: ${String(rows[0].name)}`);
      await expect(first).toBeVisible();
      const tab = await tabBarTop(page);
      const meal = (await page.getByRole('heading', { name: lt.meals.pusryciai, level: 2 }).boundingBox())!;
      const e = (await first.boundingBox())!;
      console.log(`first meal top ${Math.round(meal.y)}, first entry bottom ${Math.round(e.y + e.height)}, tab bar top ${Math.round(tab)}`);
      expect(meal.y).toBeLessThan(tab - 40);
      expect(e.y + e.height).toBeLessThanOrEqual(tab);
      expect(await scrollTop(page)).toBe(0);
      expect(await noTextOverflow(page)).toEqual([]);
      expect(await readable(page)).toEqual([]);
      if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/diena-${scheme}.png` });
    });

    test('swipe right goes to the day before, swipe left comes back; on today swipe left does nothing', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await start(page, [...normalDay(), entry(YESTERDAY, { name: 'Vakarykštis sumuštinis', kcal: '320' })]);
      expect(dayParam(page)).toBeNull();
      await swipeLeft(page); // today: nothing
      await page.waitForTimeout(300);
      expect(dayParam(page)).toBeNull();
      await expect(page.getByRole('button', { name: /^Kalorijos 1.500/ })).toBeVisible();
      await swipeRight(page);
      await expect.poll(() => dayParam(page)).toBe(YESTERDAY);
      await expect(page.getByText('Vakarykštis sumuštinis')).toBeVisible();
      await expect(page.getByRole('button', { name: /^Kalorijos 320/ })).toBeVisible();
      await page.waitForTimeout(500);
      await swipeLeft(page);
      await expect.poll(() => dayParam(page)).toBeNull();
      await expect(page.getByRole('button', { name: /^Kalorijos 1.500/ })).toBeVisible();
      await page.waitForTimeout(500);
      expect(errors).toEqual([]);
      // two days back, then one forward (each time after the new day has finished loading: a finger that lands on a card which is
      // replaced while the finger is still down never reaches the screen, in a browser or on a phone)
      await swipeRight(page);
      await expect.poll(() => dayParam(page)).toBe(YESTERDAY);
      await expect(page.getByRole('button', { name: /^Kalorijos 320/ })).toBeVisible();
      await page.waitForTimeout(500);
      await swipeRight(page);
      await expect.poll(() => dayParam(page)).toBe(vilniusDay(2));
      await expect(page.getByRole('button', { name: /^Kalorijos 0 / })).toBeVisible();
      await page.waitForTimeout(500);
      await swipeLeft(page);
      await expect.poll(() => dayParam(page)).toBe(YESTERDAY);
    });

    test('a swipe that starts at the screen edge is ignored; so are short, mostly vertical and multi-step wobbles', async ({ page }) => {
      await start(page, normalDay());
      await finger(page, { x: 8, y: 330 }, { x: 200, y: 330 }); // left edge (Safari back)
      await finger(page, { x: 352, y: 330 }, { x: 150, y: 330 }); // right edge
      await finger(page, { x: 23, y: 330 }, { x: 220, y: 330 }); // 1 px inside the 24 px edge band
      await finger(page, { x: 100, y: 330 }, { x: 140, y: 330 }); // too short
      await finger(page, { x: 100, y: 330 }, { x: 190, y: 480 }); // more down than sideways
      await page.waitForTimeout(400);
      expect(dayParam(page)).toBeNull();
      // just inside the edge band it works
      await finger(page, { x: 30, y: 330 }, { x: 200, y: 330 });
      await expect.poll(() => dayParam(page)).toBe(YESTERDAY);
    });

    test('vertical scrolling is not hijacked: a finger dragging up scrolls, the day stays', async ({ page }) => {
      await start(page, normalDay());
      expect(await page.evaluate(() => Math.max(0, ...Array.from(document.querySelectorAll<HTMLElement>('*')).filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight - e.clientHeight)))).toBeGreaterThan(100);
      await finger(page, { x: 180, y: 600 }, { x: 200, y: 200 }, 16); // up, with a little drift to the side
      await expect.poll(() => scrollTop(page)).toBeGreaterThan(50);
      await page.waitForTimeout(300);
      expect(dayParam(page)).toBeNull();
      // and a sideways swipe still works after scrolling
      await swipeRight(page, 300);
      await expect.poll(() => dayParam(page)).toBe(YESTERDAY);
    });

    test('no swiping while the details sheet is open or an entry is being edited; the arrows and the date button keep working', async ({ page }) => {
      await start(page, normalDay());
      await openDayDetails(page);
      await swipeRight(page, 300);
      await page.waitForTimeout(300);
      expect(dayParam(page)).toBeNull();
      await closeDayDetails(page);
      await page.getByLabel(`${lt.live.editEntry}: Avižų košė`).click();
      await expect(page.getByTestId('entry-editor')).toBeVisible();
      await swipeRight(page, 100);
      await page.waitForTimeout(300);
      expect(dayParam(page)).toBeNull();
      await expect(page.getByTestId('entry-editor')).toBeVisible();

      // arrows + "Šiandien"
      await page.getByRole('button', { name: lt.day.prev }).click();
      await expect.poll(() => dayParam(page)).toBe(YESTERDAY);
      await page.getByRole('button', { name: lt.day.today, exact: true }).click();
      await expect.poll(() => dayParam(page)).toBeNull();
      await page.getByRole('button', { name: lt.day.next }).click();
      await expect.poll(() => dayParam(page)).toBe(vilniusDay(-1));
    });

    test('screenshots (only with UI_SHOT_DIR): over target, empty day', async ({ page }) => {
      test.skip(!SHOT_DIR, 'only when UI_SHOT_DIR is set');
      await start(page, [
        entry(TODAY, { meal: 'pusryciai', name: 'Sūrio sumuštinis', kcal: '2530', protein_g: '100', fat_g: '95', carbs_g: '200' }),
        entry(TODAY, { meal: 'pietus', name: 'Mišrainė', kcal: null, protein_g: null, fat_g: null, carbs_g: null, confidence: 'unclear' }),
      ]);
      await page.screenshot({ path: `${SHOT_DIR}/diena-virsyta-${scheme}.png` });
      await openDayDetails(page);
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${SHOT_DIR}/diena-detales-virsyta-${scheme}.png` });
      await closeDayDetails(page);
      await page.getByRole('button', { name: lt.day.prev }).click();
      await expect(page.getByText(lt.live.emptyDayTitle)).toBeVisible();
      await page.screenshot({ path: `${SHOT_DIR}/diena-tuscia-${scheme}.png` });
    });
  });
}
