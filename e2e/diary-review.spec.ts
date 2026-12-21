import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';

// Fixes after the review of PR 3b: ids after success, a deleted answer, midnight, the usual portion.
test.use({ baseURL: 'http://localhost:8082' });

const EGG = 'Kiaušinis';
const exact = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s')}$`);
const D17_MORNING = new Date('2026-12-17T08:00:00Z'); // 10:00 in Vilnius
const D18_MORNING = new Date('2026-12-18T08:00:00Z');

/** Every client_id / batch_id the app sent to log_meal, in order. */
function watchLogCalls(page: Page) {
  const sent: { clientId: string; batchId: string }[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/rest/v1/rpc/log_meal')) {
      const b = r.postDataJSON() as { p_batch_id: string; p_items: { client_id: string }[] };
      sent.push({ clientId: b.p_items[0].client_id, batchId: b.p_batch_id });
    }
  });
  return sent;
}

async function start(page: Page, path = '/', seed?: (d: DiaryBehaviour) => void) {
  const diary = diaryBehaviour();
  seed?.(diary);
  await fakeSupabase(page, foodsBehaviour(), diary);
  await page.goto(path);
  await signIn(page);
  return diary;
}

const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
// after midnight "Kita diena" is no longer the end of the road: it leads to tomorrow, shown plainly as a plan
async function expectNextIsPlan(page: Page, tomorrowRe: RegExp) {
  const next = page.getByRole('button', { name: lt.day.next });
  await expect(next).toBeEnabled();
  await next.click();
  await expect(page.getByText(tomorrowRe)).toBeVisible();
  await expect(page.getByText(lt.copy.futureBanner)).toBeVisible();
}
const live = (d: DiaryBehaviour) => d.rows.filter((r) => r.deleted_at === null);

async function openEgg(page: Page) {
  await page.getByRole('tab', { name: lt.tabs.foods }).click();
  await page.getByLabel(lt.foods.search.label).fill('kiausinis');
  await page.getByText(EGG, { exact: true }).click();
  await expect(page.getByRole('heading', { name: lt.live.formTitle })).toBeVisible();
}

const row = (over: Record<string, unknown>) => ({
  id: 'bbbbbbbb-0000-4000-8000-0000000000e1', client_id: 'seed-1', batch_id: null, local_date: '2026-12-17', meal: 'pusryciai', name: EGG, reference_food_id: FAKE_FOOD_ID(1),
  confidence: 'verified', note: null, grams: 100, portion_label: null, portion_count: null, kcal: '155', protein_g: '12.6', fat_g: '10.6', carbs_g: '1.1', fiber_g: null,
  sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null, ...over,
});

test.describe('1. Įrašyti → "Atgal" → "Įrašyti" is a second entry; a failure keeps the ids', () => {
  test('after success the form has new ids and the database has 2 rows', async ({ page }) => {
    await page.clock.setFixedTime(D17_MORNING);
    const sent = watchLogCalls(page);
    const diary = await start(page);
    await openEgg(page);
    await page.getByRole('button', { name: lt.live.formSubmit }).click();
    await expect(page.getByText(/^✓ Įrašyta: /)).toBeVisible();
    expect(diary.rows).toHaveLength(1);

    await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible(); // on Diena before going back
    await page.goBack();
    await expect(page.getByRole('heading', { name: lt.live.formTitle })).toBeVisible();
    await page.getByRole('button', { name: lt.live.formSubmit }).click();
    await expect(page.getByText(/^✓ Įrašyta: /)).toBeVisible();

    expect(sent).toHaveLength(2);
    expect(sent[1].clientId).not.toBe(sent[0].clientId);
    expect(sent[1].batchId).not.toBe(sent[0].batchId);
    expect(diary.rows).toHaveLength(2);
    expect(new Set(diary.rows.map((r) => r.client_id)).size).toBe(2);
  });

  test('after a failure and after a lost answer the ids stay the same: still one row', async ({ page }) => {
    await page.clock.setFixedTime(D17_MORNING);
    const sent = watchLogCalls(page);
    const diary = await start(page);
    await openEgg(page);

    // 1) no internet: nothing sent through, the retry reuses the ids
    diary.failNextLog = true;
    await page.getByRole('button', { name: lt.live.formSubmit }).click();
    await expect(page.getByText(lt.foods.search.offlineTitle)).toBeVisible();
    // 2) the answer is lost after the server saved the entry
    await page.route('**/rest/v1/rpc/log_meal', async (route) => {
      await page.unroute('**/rest/v1/rpc/log_meal');
      const b = route.request().postDataJSON() as { p_items: { client_id: string }[]; p_local_date: string; p_meal: string };
      // the server saved the entry ...
      diary.rows.push(row({ id: 'bbbbbbbb-0000-4000-8000-0000000000e2', client_id: b.p_items[0].client_id, local_date: b.p_local_date, meal: b.p_meal, grams: 50 }) as never);
      // ... but the answer never arrives
      await route.abort('connectionreset');
    });
    await page.getByRole('button', { name: lt.states.retry }).click();
    await expect.poll(() => diary.rows.length).toBe(1);
    await expect(page.getByText(lt.foods.search.offlineTitle)).toBeVisible();
    await page.getByRole('button', { name: lt.states.retry }).click();
    await expect(page.getByText(/^✓ Įrašyta: /)).toBeVisible();

    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((s) => s.clientId)).size).toBe(1);
    expect(new Set(sent.map((s) => s.batchId)).size).toBe(1);
    expect(diary.rows).toHaveLength(1);
  });
});

test.describe('2. Įrašyti → "Atšaukti" → "Atgal" → "Įrašyti"', () => {
  test('makes a new entry; the old one stays deleted', async ({ page }) => {
    await page.clock.setFixedTime(D17_MORNING);
    const diary = await start(page);
    await openEgg(page);
    await page.getByRole('button', { name: lt.live.formSubmit }).click();
    await page.getByRole('button', { name: lt.common.cancel }).click();
    await expect.poll(() => live(diary).length).toBe(0);

    await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible(); // on Diena before going back
    await page.goBack();
    await page.getByRole('button', { name: lt.live.formSubmit }).click();
    await expect(page.getByText(/^✓ Įrašyta: /)).toBeVisible();
    expect(diary.rows).toHaveLength(2);
    expect(live(diary)).toHaveLength(1);
    expect(diary.rows[0].deleted_at).not.toBeNull();
    await expect(page.getByText(/grąžinti dienoje/)).toHaveCount(0);
  });

  test('if the server still answers with a deleted row: no "Įrašyta", no text about Diena, "Įrašyti iš naujo" makes a new entry only on a press', async ({ page }) => {
    await page.clock.setFixedTime(D17_MORNING);
    const sent = watchLogCalls(page);
    const diary = await start(page, '/', (d) => d.rows.push(row({ deleted_at: '2026-12-17T07:00:00Z' }) as never));
    await openEgg(page);
    // the form's ids are random, so make the server answer with the deleted row once
    let answered = false;
    await page.route('**/rest/v1/rpc/log_meal', async (route) => {
      if (answered) return route.fallback();
      answered = true;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([diary.rows[0]]) });
    });
    await page.getByRole('button', { name: lt.live.formSubmit }).click();
    await expect(page.getByText(`⚠ ${lt.live.wasDeleted(EGG)}`)).toBeVisible();
    await expect(page.getByText(/^✓ Įrašyta: /)).toHaveCount(0);
    await expect(page.getByText(/grąžinti dienoje/)).toHaveCount(0);
    expect(live(diary)).toHaveLength(0);

    await page.getByRole('button', { name: lt.live.logAgain }).click();
    await expect(page.getByText(/^✓ Įrašyta: /)).toBeVisible();
    expect(sent).toHaveLength(2);
    expect(sent[1].clientId).not.toBe(sent[0].clientId);
    expect(live(diary)).toHaveLength(1);
  });
});

test.describe('3. a screen left open over midnight', () => {
  test('Diena, not editing: the new day is shown, "Kita diena" is off, no "Šiandien"', async ({ page }) => {
    await page.clock.setFixedTime(D17_MORNING);
    await start(page);
    await expect(page.getByText(/gruodžio\s17\sd\./)).toBeVisible();
    await page.clock.setFixedTime(D18_MORNING);
    await comeBack(page);
    await expect(page.getByText(/gruodžio\s18\sd\./)).toBeVisible();
    await expect(page.getByText(lt.copy.futureBanner)).toHaveCount(0); // the new day is an ordinary day, not a plan
    await expect(page.getByRole('button', { name: lt.day.today, exact: true })).toHaveCount(0);
    await expectNextIsPlan(page, /gruodžio\s19\sd\./);
  });

  test('Diena of a past day opened yesterday: "Šiandien" appears and "Kita diena" is on', async ({ page }) => {
    await page.clock.setFixedTime(D17_MORNING);
    await start(page, '/?diena=2026-12-17'); // a link with an explicit day
    await expect(page.getByText(/gruodžio\s17\sd\./)).toBeVisible();
    await expect(page.getByRole('button', { name: lt.day.today, exact: true })).toHaveCount(0);
    await page.clock.setFixedTime(D18_MORNING);
    await comeBack(page);
    await expect(page.getByText(/gruodžio\s17\sd\./)).toBeVisible();
    await expect(page.getByRole('button', { name: lt.day.today, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: lt.day.next })).toBeEnabled();
  });

  test('Diena while correcting an entry: the day stays, "Šiandien" appears; pressing it shows the new day', async ({ page }) => {
    await page.clock.setFixedTime(D17_MORNING);
    await start(page, '/', (d) => d.rows.push(row({}) as never));
    await page.getByRole('button', { name: `${lt.live.editEntry}: ${EGG}` }).click();
    await expect(page.getByTestId('entry-editor')).toBeVisible();
    await page.clock.setFixedTime(D18_MORNING);
    await comeBack(page);
    await expect(page.getByText(/gruodžio\s17\sd\./)).toBeVisible();
    await expect(page.getByTestId('entry-editor')).toBeVisible();
    await expect(page.getByRole('button', { name: lt.day.today, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: lt.day.next })).toBeEnabled();
    await page.getByRole('button', { name: lt.day.today, exact: true }).click();
    await expect(page.getByText(/gruodžio\s18\sd\./)).toBeVisible();
    await expect(page.getByText(lt.copy.futureBanner)).toHaveCount(0);
    await expectNextIsPlan(page, /gruodžio\s19\sd\./);
  });

  test('the timer alone (no return to the app) notices midnight too', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-17T21:59:40Z') }); // 23:59:40 in Vilnius
    await start(page);
    await expect(page.getByText(/gruodžio\s17\sd\./)).toBeVisible();
    await page.clock.runFor(60_000);
    await expect(page.getByText(/gruodžio\s18\sd\./)).toBeVisible();
    await expect(page.getByText(lt.copy.futureBanner)).toHaveCount(0);
    await expectNextIsPlan(page, /gruodžio\s19\sd\./);
  });

  test('Įrašyti form opened before midnight keeps saying which day it writes to', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-17T21:30:00Z')); // 23:30 on the 17th
    const diary = await start(page);
    await openEgg(page);
    await expect(page.getByTestId('day-banner')).toHaveCount(0);
    await page.clock.setFixedTime(new Date('2026-12-17T22:30:00Z')); // 00:30 on the 18th
    await comeBack(page);
    await expect(page.getByTestId('day-banner').filter({ visible: true })).toBeVisible();
    await expect(page.getByTestId('day-banner').filter({ visible: true })).toContainText(/vakar|gruodžio\s17/);
    await page.getByRole('button', { name: lt.live.formSubmit }).click();
    await expect(page.getByText(/^✓ Įrašyta: /)).toBeVisible();
    expect(diary.rows[0].local_date).toBe('2026-12-17');
  });

  test('tab Įrašyti left open over midnight: the day banner appears when "+" would go to the day before', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-17T21:30:00Z'));
    await start(page, '/', (d) => d.rows.push(row({ local_date: '2026-12-17' }) as never));
    await page.getByRole('tab', { name: lt.tabs.log }).click();
    await expect(page.getByLabel(lt.common.search)).toBeVisible(); // the tab is open (opened before midnight)
    await expect(page.getByTestId('day-banner').filter({ visible: true })).toHaveCount(0);
    await page.clock.setFixedTime(new Date('2026-12-17T22:30:00Z'));
    await comeBack(page);
    await expect(page.getByTestId('day-banner').filter({ visible: true })).toBeVisible();
  });
});

test.describe('4. the usual portion is chosen beforehand, not the smallest', () => {
  const portionChip = (page: Page, re: RegExp) => page.getByRole('radio', { name: re });

  test('egg: M', async ({ page }) => {
    await page.clock.setFixedTime(D17_MORNING);
    await start(page, `/produktas/${FAKE_FOOD_ID(1)}`);
    await expect(page.getByRole('heading', { name: lt.live.formTitle })).toBeVisible();
    await expect(portionChip(page, /M dydis/)).toBeChecked();
    await expect(portionChip(page, /S dydis/)).not.toBeChecked();
    await expect(page.getByText(/^Bus įrašyta: 1\s×\skiaušinis,\sM\sdydis/)).toBeVisible();
  });

  test('bread: "duonos riekė" although another portion is listed first', async ({ page }) => {
    await page.clock.setFixedTime(D17_MORNING);
    await start(page, `/produktas/${FAKE_FOOD_ID(5)}`);
    await expect(page.getByRole('heading', { name: lt.live.formTitle })).toBeVisible();
    await expect(portionChip(page, /duonos riekė/)).toBeChecked();
    await expect(portionChip(page, /kepaliukas/)).not.toBeChecked();
  });

  test('another product with several portions: nothing is chosen, nothing is logged without an amount', async ({ page }) => {
    await page.clock.setFixedTime(D17_MORNING);
    const diary = await start(page, `/produktas/${FAKE_FOOD_ID(4)}`);
    await expect(page.getByRole('heading', { name: lt.live.formTitle })).toBeVisible();
    await expect(portionChip(page, /puodelis/)).toBeVisible();
    await expect(portionChip(page, /puodelis/)).not.toBeChecked();
    await expect(portionChip(page, /porcija/)).not.toBeChecked();
    await expect(page.getByText(/^Bus įrašyta:/)).toHaveCount(0);
    await page.getByRole('button', { name: lt.live.formSubmit }).click();
    await expect(page.getByText(`⚠ ${lt.live.formNeedAmount}`)).toBeVisible();
    expect(diary.logCalls).toBe(0);
    await portionChip(page, /puodelis/).click();
    await expect(page.getByText(/^Bus įrašyta: 1\s×\spuodelis/)).toBeVisible();
  });
});
