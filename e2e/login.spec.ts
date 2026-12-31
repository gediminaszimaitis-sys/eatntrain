import { expect, test } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { fakeSupabase, GOOD, signIn } from './fake-supabase';
import { openLog, shownOnTop } from './helpers';


test.describe('published build: login', () => {
  test.use({ baseURL: 'http://localhost:8082' });

  test('asks for a login first; no app, no sketch ribbon, no sign-up', async ({ page }) => {
    await fakeSupabase(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: lt.auth.title, level: 1 })).toBeVisible();
    await expect(page.getByLabel(lt.auth.email)).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect(page.getByTestId('env-ribbon')).toHaveCount(0);
    await expect(page.getByText(/registruot/i)).toHaveCount(0);
  });

  test('wrong details: a plain message, still on the login', async ({ page }) => {
    await fakeSupabase(page);
    await page.goto('/');
    await signIn(page, { email: GOOD.email, password: 'blogas-slaptazodis' });
    await expect(page.getByText(`${lt.auth.wrongCredentials}`)).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
  });

  test('server trouble: a connection message', async ({ page }) => {
    await fakeSupabase(page);
    await page.goto('/');
    await signIn(page, { email: 'pamesta@example.invalid', password: 'x' });
    await expect(page.getByText(`${lt.auth.failed}`)).toBeVisible();
  });

  test('empty fields are caught before asking the server', async ({ page }) => {
    const calls = await fakeSupabase(page);
    await page.goto('/');
    await page.getByRole('button', { name: lt.auth.submit }).click();
    await expect(page.getByText(`${lt.auth.emailRequired}`)).toBeVisible();
    await expect(page.getByText(`${lt.auth.passwordRequired}`)).toBeVisible();
    expect(calls.filter((c) => c.includes('/token'))).toEqual([]);
  });

  test('signs in, the session survives a refresh, and signing out really signs out', async ({ page }) => {
    await fakeSupabase(page);
    await page.goto('/');
    await signIn(page);
    await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
    await expect(page.getByTestId('env-ribbon')).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
    await expect(page.getByLabel(lt.auth.email)).toHaveCount(0);

    await page.getByRole('tab', { name: lt.tabs.profile }).click();
    await expect(page.getByText(`${lt.auth.signedInAs}: ${GOOD.email}`)).toBeVisible();
    await page.getByRole('button', { name: new RegExp(lt.profile.signOut) }).click();
    await expect(page.getByLabel(lt.auth.email)).toBeVisible();

    await page.reload();
    await expect(page.getByLabel(lt.auth.email)).toBeVisible(); // stays signed out
    await expect(page.getByRole('tab')).toHaveCount(0);
  });

  test('opening a deeper address while signed out lands on that address after login', async ({ page }) => {
    await fakeSupabase(page);
    await page.goto('/produktai');
    await expect(page.getByLabel(lt.auth.email)).toBeVisible();
    await signIn(page);
    await expect(page.getByRole('heading', { name: lt.foods.title, level: 1 })).toBeVisible();
    await expect(page).toHaveURL(/\/produktai$/);
  });

  test('no screen of the real app shows the sample-data note: all of them show real data', async ({ page }) => {
    await fakeSupabase(page);
    await page.goto('/');
    await signIn(page);
    for (const tab of [lt.tabs.day, lt.tabs.foods, lt.tabs.trends, lt.tabs.profile]) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.getByRole('tab', { name: tab, selected: true })).toBeVisible();
      await expect.poll(() => shownOnTop(page, 'sample-data-banner'), { message: tab }).toBe(0);
    }
    await openLog(page); // the centre "+" (it replaced the Įrašyti tab)
    await expect.poll(() => shownOnTop(page, 'sample-data-banner'), { message: lt.tabs.newEntry }).toBe(0);
    await page.goto('/produktas/obuolys'); // a made-up id is asked from the database like any other: never the sketch product
    await expect(page.getByTestId('screen-root')).toBeVisible();
    await expect(page.getByRole('button', { name: /Įrašyti į dieną/ })).toHaveCount(0); // not the sketch product's button
    await expect(page.getByTestId('sample-data-banner')).toHaveCount(0);
  });

  test('ignores the sketch switches (?busena=, ?scenarijus=)', async ({ page }) => {
    await fakeSupabase(page);
    await page.goto('/?busena=klaida&scenarijus=virsyta');
    await signIn(page);
    await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
    await expect(page.getByText(/Kažkas nepavyko/)).toHaveCount(0);
    await expect(page.getByText(/^Viršyta/)).toHaveCount(0);
    await expect(page.getByText(lt.live.emptyDayTitle)).toBeVisible();
  });
});

test.describe('sketch build (previews)', () => {
  test('has the "BANDYMŲ APLINKA" ribbon, no login, and never talks to a database', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.hostname !== 'localhost') requests.push(r.url());
    });
    await page.goto('/');
    await expect(page.getByTestId('env-ribbon')).toHaveText(lt.env.ribbon);
    await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
    await expect(page.getByLabel(lt.auth.email)).toHaveCount(0);
    // the ONE sample-data note belongs to the sketch frame: it is shown once on every screen (tabs kept behind another screen add no second one)
    for (const tab of [lt.tabs.day, lt.tabs.foods, lt.tabs.trends, lt.tabs.profile]) {
      await page.getByRole('tab', { name: tab }).click();
      await expect.poll(() => shownOnTop(page, 'env-ribbon')).toBe(1);
      await expect.poll(() => shownOnTop(page, 'sample-data-banner'), { message: tab }).toBe(1);
      await expect(page.getByText(lt.env.sampleData)).toHaveCount(1);
    }
    await openLog(page);
    await expect.poll(() => shownOnTop(page, 'sample-data-banner'), { message: lt.tabs.newEntry }).toBe(1);
    await expect(page.getByText(lt.env.sampleData)).toHaveCount(1);
    expect(requests).toEqual([]);
  });

  test('the sketch bundle holds neither the made-up address nor the key of the other build', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
    const text = files('dist').filter((f) => /\.(js|html)$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(text).not.toContain('127.0.0.1:54321');
    expect(text).not.toContain('sb_publishable_e2e_made_up_key');
  });
});
