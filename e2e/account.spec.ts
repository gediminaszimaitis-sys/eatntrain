import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { accountBehaviour, type AccountBehaviour } from './fake-account-server';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { closeDayDetails, minFontSize, openDayDetails, shot, vilniusDay } from './helpers';

// Daily targets (Profilis + "Liko" on Diena) and the AI cost counter, with a made-up server behind the published build.
test.use({ baseURL: 'http://localhost:8082' });

const TODAY = vilniusDay();
const YESTERDAY = vilniusDay(1);
const MONTH = `${TODAY.slice(0, 7)}-01`;

function entry(n: number, day: string, over: Record<string, unknown> = {}) {
  return {
    id: `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, '0')}`, client_id: `dddddddd-0000-4000-8000-${String(n).padStart(12, '0')}`, batch_id: null, local_date: day, meal: 'pietus',
    name: 'Bandomasis patiekalas', reference_food_id: FAKE_FOOD_ID(1), confidence: 'verified', note: null, grams: 100, portion_label: null, portion_count: null,
    kcal: '500', protein_g: '30', fat_g: '10', carbs_g: '40', fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null, ...over,
  };
}

async function start(page: Page, opts: { path?: string; account?: Partial<AccountBehaviour>; rows?: DiaryBehaviour['rows'] } = {}) {
  const diary = diaryBehaviour();
  diary.rows.push(...(opts.rows ?? []));
  const account = accountBehaviour(opts.account);
  await fakeSupabase(page, foodsBehaviour(), diary, undefined, account);
  await page.goto(opts.path ?? '/profilis');
  await signIn(page);
  return { diary, account };
}

async function expectFits(page: Page) {
  const w = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
  expect(w.c).toBe(360);
  expect(w.s).toBeLessThanOrEqual(360);
  expect(await minFontSize(page)).toBeGreaterThanOrEqual(12);
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll<HTMLElement>('[role=button],[role=tab],input').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.getAttribute('aria-label') || el.textContent?.slice(0, 20) || el.tagName}: ${Math.round(r.width)}×${Math.round(r.height)}`);
    });
    return out;
  });
  expect(bad, `small controls:\n${bad.join('\n')}`).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`goals and AI cost, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('Profilis: the current goal is shown; a new goal starts today (one INSERT, earlier days keep theirs); the same day again is an UPDATE', async ({ page }) => {
      const { account } = await start(page);
      await expect(page.getByLabel(lt.goals.kcalLabel)).toHaveValue('2300');
      await expect(page.getByLabel(lt.goals.proteinLabel)).toHaveValue('150');
      await shot(page, 'profilis-tikslai', scheme);
      await expectFits(page);
      await page.getByLabel(lt.goals.kcalLabel).fill('2100');
      await page.getByRole('button', { name: lt.goals.save }).click();
      await expect(page.getByText(new RegExp(lt.goals.saved))).toBeVisible();
      expect(account.writes).toEqual(['POST']);
      const mine = account.targets.find((t) => t.valid_from === TODAY)!;
      expect(mine).toMatchObject({ kcal: 2100, protein_g: 150, fat_g: 75, carbs_g: 250, water_ml: 2000 }); // fat, carbs, water carried over
      expect(account.targets.find((t) => t.valid_from === '2026-01-01')!.kcal).toBe(2300); // the old goal is untouched
      // the same day again: an update, no error
      await page.getByLabel(lt.goals.kcalLabel).fill('2000');
      await page.getByRole('button', { name: lt.goals.save }).click();
      await expect(page.getByText(new RegExp(lt.goals.saved))).toBeVisible();
      expect(account.writes).toEqual(['POST', 'PATCH']);
      expect(account.targets.filter((t) => t.valid_from === TODAY)).toHaveLength(1);
      expect(account.targets.find((t) => t.valid_from === TODAY)!.kcal).toBe(2000);
    });

    test('Profilis stays open as a tab: coming back shows a photo taken meanwhile and a changed goal, but keeps numbers typed and not saved', async ({ page }) => {
      const { account } = await start(page);
      await expect(page.getByText(lt.aiUsage.none)).toBeVisible();
      await page.getByLabel(lt.goals.kcalLabel).fill('1900'); // typed, not saved
      await page.getByRole('tab', { name: lt.tabs.day }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      // meanwhile: a photo was logged (a cost row) and the goal changed elsewhere
      account.usage.push({ status: 'done', cost_usd: 0.0123, month_start: MONTH });
      account.targets.push({ id: 'cccccccc-0000-4000-8000-0000000000aa', user_id: 'aaaaaaaa-0000-4000-8000-000000000001', valid_from: YESTERDAY, kcal: 2250, protein_g: 150, fat_g: 75, carbs_g: 250, water_ml: 2000, reason: null });
      await page.getByRole('tab', { name: lt.tabs.profile }).click();
      await expect(page.getByText(lt.aiUsage.none)).toHaveCount(0);
      await expect(page.getByText(lt.aiUsage.photos(1))).toBeVisible();
      await expect(page.getByText(/^Dabar: 2\s?250\skcal/)).toBeVisible(); // the shown goal is fresh
      await expect(page.getByLabel(lt.goals.kcalLabel)).toHaveValue('1900'); // the typed number stays
      // an untouched field follows the fresh goal
      await page.getByRole('tab', { name: lt.tabs.day }).click();
      account.targets.find((t) => t.valid_from === YESTERDAY)!.protein_g = 140;
      await page.getByRole('tab', { name: lt.tabs.profile }).click();
      await expect(page.getByLabel(lt.goals.proteinLabel)).toHaveValue('140');
      await expect(page.getByLabel(lt.goals.kcalLabel)).toHaveValue('1900');
    });

    test('Profilis (signed in) has no made-up data: no sample banner, no "About me", no dead Connect/Export buttons; the goal date has no weekday', async ({ page }) => {
      await start(page);
      await expect(page.getByLabel(lt.goals.kcalLabel)).toBeVisible();
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(0);
      await expect(page.getByText(lt.sketch.fictional)).toHaveCount(0);
      await expect(page.getByText(lt.profile.about, { exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: lt.profile.connect })).toHaveCount(0);
      await expect(page.getByRole('button', { name: lt.profile.export })).toHaveCount(1); // the live "all my data" button; the sketch's dead one is not shown
      await expect(page.getByText('Galioja nuo sausio 1\u00a0d.')).toBeVisible();
    });

    test('Profilis: a double tap saves once; wrong numbers are explained; no connection keeps what was typed', async ({ page }) => {
      const { account } = await start(page);
      await page.getByLabel(lt.goals.kcalLabel).fill('120');
      await page.getByRole('button', { name: lt.goals.save }).click();
      await expect(page.getByText(new RegExp(lt.goals.errKcalRange))).toBeVisible();
      await shot(page, 'profilis-tikslai-klaida', scheme);
      expect(account.writes).toEqual([]);
      await page.getByLabel(lt.goals.kcalLabel).fill('1900');
      await page.getByRole('button', { name: lt.goals.save }).dblclick();
      await expect(page.getByText(new RegExp(lt.goals.saved))).toBeVisible();
      expect(account.writes.length).toBe(1);
      account.failTargets = true;
      await page.getByLabel(lt.goals.kcalLabel).fill('1800');
      await page.getByRole('button', { name: lt.goals.save }).click();
      await expect(page.getByText(new RegExp(lt.goals.saveOffline))).toBeVisible();
      await expect(page.getByLabel(lt.goals.kcalLabel)).toHaveValue('1800');
    });

    test('Profilis: the cost counter shows this month\'s photos and dollars, failed calls that cost included', async ({ page }) => {
      await start(page, {
        account: {
          usage: [
            { status: 'done', cost_usd: '0.0123', month_start: MONTH }, { status: 'done', cost_usd: '0.0201', month_start: MONTH },
            { status: 'failed', cost_usd: '0.0050', month_start: MONTH }, { status: 'failed', cost_usd: '0', month_start: MONTH },
            { status: 'done', cost_usd: '9', month_start: '2020-01-01' }, // another month: not counted
          ],
        },
      });
      await expect(page.getByText('Nuotraukų: 2')).toBeVisible();
      await expect(page.getByText('Kaina: $0,037')).toBeVisible(); // 0.0123 + 0.0201 + 0.005
      await expect(page.getByText(/Nepavykę kvietimai: 2, kainavo \$0,005/)).toBeVisible();
      await shot(page, 'profilis-nuotrauku-kaina', scheme);
    });

    test('Profilis: the cost counter says so when there were no photos yet', async ({ page }) => {
      await start(page);
      await expect(page.getByText(lt.aiUsage.none)).toBeVisible();
    });

    test('Diena: no goal – a plain note with a way to set it', async ({ page }) => {
      await start(page, { path: '/', account: { targets: [] }, rows: [entry(1, TODAY)] });
      await expect(page.getByText(lt.goals.unsetTitle)).toBeVisible();
      await page.getByRole('button', { name: lt.goals.unsetAction }).click();
      await expect(page).toHaveURL(/\/profilis/);
    });

    test('Diena: how much is left; a goal set today does not change yesterday; incomplete and "Neaišku" numbers are named', async ({ page }) => {
      await start(page, {
        path: '/',
        account: {
          targets: [
            { id: 'cccccccc-0000-4000-8000-000000000001', user_id: 'x', valid_from: '2026-01-01', kcal: 2300, protein_g: 150, fat_g: null, carbs_g: null, water_ml: null, reason: null },
            { id: 'cccccccc-0000-4000-8000-000000000002', user_id: 'x', valid_from: TODAY, kcal: 1800, protein_g: 100, fat_g: null, carbs_g: null, water_ml: null, reason: null },
          ],
        },
        rows: [
          entry(1, TODAY), entry(2, TODAY, { name: 'Sudėtinis užkandis', reference_food_id: null, confidence: 'unclear', kcal: '350', protein_g: null }),
          entry(3, TODAY, { name: 'Be kalorijų', kcal: null, protein_g: null }),
          entry(4, YESTERDAY, { kcal: '1000', protein_g: '90' }),
        ],
      });
      // today: goal 1800, eaten 500 + 350 (+ one entry with no kcal): the header is compact, the words are in "Detalės"
      await expect(page.getByTestId('tile-kcal')).toBeVisible();
      await openDayDetails(page);
      await expect(page.getByText(/Liko\s950/)).toBeVisible();
      await expect(page.getByText(/Skaičius nepilnas: 1 iš 3 įrašų kalorijų neturi/)).toBeVisible();
      await expect(page.getByText(/Į sumą įskaityta „Neaišku“: 350.*1 įrašas/)).toBeVisible();
      await expect(page.getByText(/Skaičius nepilnas: 2 iš 3 įrašų baltymų neturi/)).toBeVisible();
      await shot(page, 'diena-liko', scheme);
      await closeDayDetails(page);
      await expectFits(page);
      // yesterday: its own (older) goal of 2300
      await page.getByRole('button', { name: lt.day.prev }).click();
      await openDayDetails(page);
      await expect(page.getByText(/Liko\s1\s?300/)).toBeVisible();
      await expect(page.getByText(/Suvalgyta.*iš.*2\s?300/)).toBeVisible();
    });

    test('Diena: over the goal is said in words; the goal could not be loaded: a message with a retry', async ({ page }) => {
      const { account } = await start(page, { path: '/', rows: [entry(1, TODAY, { kcal: '2500', protein_g: '200' })] });
      await openDayDetails(page);
      await expect(page.getByText(/Viršyta\s200/)).toBeVisible();
      await expect(page.getByText(lt.day.goalReached)).toBeVisible();
      await closeDayDetails(page);
      account.failTargets = true;
      await page.getByRole('button', { name: lt.day.prev }).click();
      await page.getByRole('button', { name: lt.day.next }).click();
      await expect(page.getByText(new RegExp(lt.goals.loadFailed))).toBeVisible();
      await shot(page, 'diena-tikslas-klaida', scheme);
      account.failTargets = false;
      await page.getByRole('button', { name: lt.states.retry }).click();
      await openDayDetails(page);
      await expect(page.getByText(/Viršyta\s200/)).toBeVisible();
    });
  });
}
