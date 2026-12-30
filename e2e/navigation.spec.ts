import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { openLog } from './helpers';

// 2026-12-16 08:00 in Vilnius (UTC+2) – morning, so the meal "by time of day" is Pusryčiai.
const MORNING = new Date('2026-12-16T06:00:00Z');
const YESTERDAY = '2026-12-15';

const tab = (page: Page, name: string) => page.getByRole('tab', { name });
/** Only the banner that is on screen (hidden tabs stay in the page). */
const banner = (page: Page) => page.locator('[data-testid=day-banner]:visible');
const mealLine = (page: Page, meal: string) => page.getByText(`${lt.log.mealRow}: ${meal}`);

test.describe('which day and meal "Įrašyti" starts with', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(MORNING); // only the date is fixed; timers still run
  });

  test('previous day → "+" on Užkandžiai → Diena → "Šiandien" → tab "Įrašyti" starts from today and the meal for the time', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: lt.day.prev }).click();
    await expect(page).toHaveURL(new RegExp(`diena=${YESTERDAY}`));

    await page.getByRole('button', { name: `${lt.day.addTo}: ${lt.meals.uzkandziai}` }).click();
    await expect(page).toHaveURL(new RegExp(`valgis=uzkandziai.*diena=${YESTERDAY}|diena=${YESTERDAY}.*valgis=uzkandziai`));
    await expect(mealLine(page, lt.meals.uzkandziai)).toBeVisible();
    await expect(banner(page)).toBeVisible();

    await tab(page, lt.tabs.day).click();
    await page.getByRole('button', { name: lt.day.today, exact: true }).click();
    await expect(page).not.toHaveURL(/diena=/);

    await openLog(page);
    await expect(page).not.toHaveURL(/diena=|valgis=/); // the old day and meal are gone from the address
    await expect(banner(page)).toHaveCount(0);
    await expect(mealLine(page, lt.meals.pusryciai)).toBeVisible();

    // …and what is logged now really goes to today, not to yesterday
    await page.getByRole('button', { name: new RegExp(`^${lt.log.addAria}: Obuolys`) }).click();
    await expect(page.getByText(/Įrašyta: Obuolys, 180\sg → Pusryčiai/)).toBeVisible();
    await tab(page, lt.tabs.day).click();
    await expect(page.getByLabel(`${lt.day.entryOpen}: Obuolys`)).toHaveCount(2); // today's seed + the new one
    await page.getByRole('button', { name: lt.day.prev }).click();
    await expect(page.getByLabel(`${lt.day.entryOpen}: Obuolys`)).toHaveCount(0); // yesterday untouched
  });

  test('pressing the tab again also forgets a day and meal chosen by hand', async ({ page }) => {
    await page.goto(`/irasyti?valgis=vakariene&diena=${YESTERDAY}`);
    await expect(mealLine(page, lt.meals.vakariene)).toBeVisible();
    await openLog(page);
    await expect(page).not.toHaveURL(/diena=|valgis=/);
    await expect(mealLine(page, lt.meals.pusryciai)).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
  });

  test('coming back from the product screen with "Atgal" keeps the day and the meal', async ({ page }) => {
    await page.goto(`/irasyti?valgis=uzkandziai&diena=${YESTERDAY}`);
    await page.getByRole('link', { name: /Obuolys/ }).first().click();
    await expect(page).toHaveURL(/\/produktas\/obuolys/);
    await expect(banner(page)).toBeVisible();

    await page.getByRole('button', { name: lt.common.back }).click();
    await expect(page).toHaveURL(/\/irasyti/);
    await expect(page).toHaveURL(new RegExp(`diena=${YESTERDAY}`));
    await expect(page).toHaveURL(/valgis=uzkandziai/);
    await expect(mealLine(page, lt.meals.uzkandziai)).toBeVisible();
    await expect(page.getByText(/^Įrašoma į: Vakar · /)).toBeVisible();
  });

  test('a meal changed by hand survives a trip to the product screen and back', async ({ page }) => {
    await page.goto('/irasyti');
    await page.getByLabel(`${lt.log.mealRow}: ${lt.meals.pusryciai}`).click();
    await page.getByRole('radio', { name: new RegExp(lt.meals.vakariene) }).click();
    await expect(mealLine(page, lt.meals.vakariene)).toBeVisible();
    await page.getByRole('link', { name: /Obuolys/ }).first().click();
    await expect(page.getByRole('radio', { name: new RegExp(lt.meals.vakariene) })).toBeVisible();
    await page.getByRole('button', { name: lt.common.back }).click();
    await expect(mealLine(page, lt.meals.vakariene)).toBeVisible();
  });

  test('"Keisti į šiandien" on Įrašyti and on the product screen', async ({ page }) => {
    await page.goto(`/irasyti?valgis=pietus&diena=${YESTERDAY}`);
    await page.getByRole('button', { name: lt.log.switchToToday }).click();
    await expect(page).not.toHaveURL(/diena=/);
    await expect(banner(page)).toHaveCount(0);
    await expect(mealLine(page, lt.meals.pietus)).toBeVisible(); // the meal stays

    await page.goto(`/produktas/obuolys?valgis=pietus&diena=${YESTERDAY}`);
    await page.getByRole('button', { name: lt.log.switchToToday }).click();
    await expect(banner(page)).toHaveCount(0);
    await page.getByRole('button', { name: /Įrašyti į dieną/ }).click();
    await expect(page.getByText(/Įrašyta: Obuolys/)).toBeVisible();
  });

  test('the banner button is missing when an existing entry is edited', async ({ page }) => {
    await page.goto(`/?diena=${YESTERDAY}`);
    await page.getByLabel(`${lt.day.entryOpen}: Lašiša, kepta`).click();
    await expect(banner(page)).toBeVisible();
    await expect(page.getByRole('button', { name: lt.log.switchToToday })).toHaveCount(0);
  });
});

test.describe('midnight', () => {
  test('after midnight, coming back to the app shows the new "today"', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-16T21:30:00Z')); // 23:30 in Vilnius
    await page.goto('/');
    await expect(page.getByText(/gruodžio\s16\sd\./)).toBeVisible();
    await expect(page.getByRole('button', { name: lt.day.today, exact: true })).toHaveCount(0);

    await page.clock.setFixedTime(new Date('2026-12-16T22:30:00Z')); // 00:30 on the 17th
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByText(/gruodžio\s17\sd\./)).toBeVisible();
    await expect(page.getByRole('button', { name: lt.day.today, exact: true })).toHaveCount(0); // it is "today", not a past day
    await expect(page.getByRole('button', { name: lt.day.next })).toBeDisabled();

    // the 16th is now a past day with the entries it had
    await page.getByRole('button', { name: lt.day.prev }).click();
    await expect(page.getByText(/gruodžio\s16\sd\./)).toBeVisible();
    await expect(page.getByRole('button', { name: lt.day.today, exact: true })).toBeVisible();
  });
});
