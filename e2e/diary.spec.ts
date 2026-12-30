import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { diaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { buttonNamed, closeDayDetails, expectTabLabelsNotClipped, minFontSize, openDayDetails, openLog, shot } from './helpers';

// The published build (real app behind a login) with a made-up server that also keeps a made-up diary.
test.use({ baseURL: 'http://localhost:8082' });

const EGG = 'Kiaušinis';
/** Text that may hold non-breaking spaces (numbers and units): any space matches. */
const exact = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s')}$`);

async function start(page: Page, path = '/') {
  const diary = diaryBehaviour();
  await fakeSupabase(page, foodsBehaviour(), diary);
  await page.goto(path);
  await signIn(page);
  return diary;
}

async function expectFits(page: Page) {
  const w = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
  expect(w.c).toBe(360);
  expect(w.s).toBeLessThanOrEqual(360);
  expect(await minFontSize(page)).toBeGreaterThanOrEqual(12);
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll<HTMLElement>('[role=button],[role=radio],[role=tab],[role=link],input').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.textContent?.slice(0, 20) || el.tagName}: ${Math.round(r.width)}×${Math.round(r.height)}`);
      if (r.left < -0.5 || r.right > 360.5) out.push('outside window');
    });
    return out;
  });
  expect(bad, `small controls:\n${bad.join('\n')}`).toEqual([]);
}

/** Search for the egg on Produktai and open it. */
async function openEgg(page: Page) {
  await page.getByRole('tab', { name: lt.tabs.foods }).click();
  await page.getByLabel(lt.foods.search.label).fill('kiausinis');
  await page.getByText(EGG, { exact: true }).click();
  await expect(page.getByRole('heading', { name: lt.live.formTitle })).toBeVisible();
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme });

    test('empty Diena has a clear "Įrašyti" button and no sample note', async ({ page }) => {
      await start(page);
      await expect(page.getByText(lt.live.emptyDayTitle)).toBeVisible();
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(0);
      await expectFits(page);
      await expectTabLabelsNotClipped(page);
      await shot(page, 'pr3b-diena-tuscia', scheme);
      await buttonNamed(page, lt.live.emptyDayAction, true).click();
      await expect(page.getByRole('heading', { name: lt.log.title, level: 1 })).toBeVisible();
      await expect(page.getByTestId('tab-plus')).not.toHaveAttribute('aria-selected', 'true');
    });

    test('whole path: search -> log -> Diena -> correct -> delete -> "Atšaukti"', async ({ page }) => {
      const diary = await start(page);
      await openEgg(page);

      // the form says exactly what will be logged; first portion is chosen
      await page.getByRole('radio', { name: lt.meals.pusryciai }).click();
      await expect(page.getByText(exact('Bus įrašyta: 1 × kiaušinis, M dydis · 50 g → Pusryčiai, šiandien'))).toBeVisible();
      await expect(page.getByText(lt.status.verified).first()).toBeVisible();
      await expectFits(page);
      await shot(page, 'pr3b-produktas-forma', scheme);

      // 2 portions
      await page.getByLabel(lt.live.formCount).fill('2');
      await expect(page.getByText(exact('Bus įrašyta: 2 × kiaušinis, M dydis · 100 g → Pusryčiai, šiandien'))).toBeVisible();
      await page.getByRole('button', { name: lt.live.formSubmit }).click();

      // lands on Diena with the confirmation
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      await expect(page.getByText(exact('Įrašyta: Kiaušinis, 2 × kiaušinis, M dydis · 100 g → Pusryčiai, šiandien'))).toBeVisible();
      await expect(page.getByText(exact('2 × kiaušinis, M dydis · 100 g · 155 kcal'))).toBeVisible();
      await openDayDetails(page);
      await expect(page.getByText(/Liko\s2\s?145/)).toBeVisible(); // the made-up goal is 2300 kcal; 155 are eaten
      await closeDayDetails(page);
      expect(diary.rows).toHaveLength(1);
      expect(diary.rows[0].grams).toBe(100);
      await expectFits(page);
      await shot(page, 'pr3b-diena-su-irasais', scheme);

      // correct the grams by hand: the portion is dropped
      await page.getByRole('button', { name: `${lt.live.editEntry}: ${EGG}` }).click();
      await expect(page.getByTestId('entry-editor')).toBeVisible();
      await shot(page, 'pr3b-diena-taisymas', scheme);
      await page.getByTestId('entry-editor').getByLabel(lt.live.gramsLabel).fill('120');
      await page.getByRole('button', { name: lt.live.save }).click();
      await expect(page.getByText(exact('120 g · 186 kcal'))).toBeVisible();
      expect(diary.rows[0].grams).toBe(120);
      expect(diary.rows[0].portion_label).toBeNull();

      // delete, then "Atšaukti"
      await page.getByRole('button', { name: `${lt.live.editEntry}: ${EGG}` }).click();
      await page.getByRole('button', { name: new RegExp(lt.live.remove) }).click();
      await expect(page.getByText(`${lt.live.removed(EGG)}`)).toBeVisible();
      await expect(page.getByText(lt.live.emptyDayTitle).filter({ visible: true })).toBeVisible();
      await shot(page, 'pr3b-diena-istrinta-atsaukti', scheme);
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText(exact('120 g · 186 kcal'))).toBeVisible();
      expect(diary.rows[0].deleted_at).toBeNull();
    });

    test('Įrašyti: the last amount, meal and day are written next to "+", and "+" logs it; "Atšaukti" removes it', async ({ page }) => {
      const diary = await start(page);
      await openEgg(page);
      await page.getByRole('button', { name: lt.live.formSubmit }).click();
      await expect(page.getByText(/^Įrašyta: /)).toBeVisible();
      await openLog(page);
      await expect(page.getByText(lt.live.listEmptyTitle)).toHaveCount(0);
      const line = page.getByText(/^1\s×\skiaušinis,\sM\sdydis\s·\s50\sg\s·\s.+\s·\sšiandien$/);
      await expect(line).toBeVisible();
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(0);
      await expect(page.getByText(lt.log.scan)).toHaveCount(0);
      await expect(page.getByText(lt.log.tabs.paste)).toHaveCount(0);
      await expectFits(page);
      await shot(page, 'pr3b-irasyti-dazni', scheme);
      await page.getByRole('button', { name: new RegExp(`^Įrašyti: ${EGG}`) }).click();
      await expect(page.getByText(/^Įrašyta: Kiaušinis, 1\s×\skiaušinis,\sM\sdydis\s·\s50\sg\s→\s/)).toBeVisible();
      await expect.poll(() => diary.rows.length).toBe(2);
      await shot(page, 'pr3b-irasyti-atsaukti', scheme);
      // the Diena tab stayed mounted: it must show the new entry when it is opened again
      await page.getByRole('tab', { name: lt.tabs.day }).click();
      await expect(page.getByText(exact('1 × kiaušinis, M dydis · 50 g · 78 kcal')).filter({ visible: true })).toHaveCount(2);
      await openLog(page);
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect.poll(() => diary.rows.filter((r) => r.deleted_at === null).length).toBe(1);
    });

    test('no internet while logging: a message, nothing lost, and the retry makes ONE entry', async ({ page }) => {
      const diary = await start(page);
      await openEgg(page);
      diary.failNextLog = true;
      await page.getByRole('button', { name: lt.live.formSubmit }).click();
      await expect(page.getByText(lt.foods.search.offlineTitle)).toBeVisible();
      expect(diary.rows).toHaveLength(0);
      await expectFits(page);
      await shot(page, 'pr3b-produktas-nera-interneto', scheme);
      await page.getByRole('button', { name: lt.states.retry }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      expect(diary.rows).toHaveLength(1);
      expect(diary.logCalls).toBe(2);
    });
  });
}

test('a conflict (same submit id, other content) shows the existing entry and makes no second one', async ({ page }) => {
  const diary = await start(page, `/produktas/${FAKE_FOOD_ID(1)}`);
  await expect(page.getByRole('heading', { name: lt.live.formTitle })).toBeVisible();
  // the server already has an entry with the id this form will use: make the form's first try fail after saving
  await page.route('**/rest/v1/rpc/log_meal', async (route) => {
    const body = route.request().postDataJSON() as { p_items: { client_id: string }[]; p_local_date: string };
    diary.rows.push({
      id: 'bbbbbbbb-0000-4000-8000-0000000000ff', client_id: body.p_items[0].client_id, batch_id: null, local_date: body.p_local_date, meal: 'pietus', name: EGG,
      reference_food_id: FAKE_FOOD_ID(1), confidence: 'verified', note: null, grams: 33, portion_label: null, portion_count: null, kcal: '51', protein_g: null, fat_g: null,
      carbs_g: null, fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null,
    });
    await route.fallback();
  });
  await page.getByRole('button', { name: lt.live.formSubmit }).click();
  await expect(page.getByText(lt.live.conflictTitle, { exact: false })).toBeVisible();
  await expect(page.getByText(exact('Esamas įrašas: Kiaušinis, 33 g, Pietūs, šiandien'))).toBeVisible();
  expect(diary.rows).toHaveLength(1);
  await page.getByRole('button', { name: lt.live.conflictFix }).click();
  await expect(page.getByTestId('entry-editor')).toBeVisible();
});
