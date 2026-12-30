import { expect, test, type Page } from '@playwright/test';

import { addDays, localDate } from '../src/domain/dates';
import { lt } from '../src/i18n/lt';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, photoBehaviour, signIn } from './fake-supabase';
import { closeDayDetails, minFontSize, openDayDetails, shot } from './helpers';

// Copying a meal (R7): "Kaip gruod. 15" in two presses -> the day shows the copies -> "Atšaukti" removes only them;
// "Kopijuoti į…" into tomorrow -> tomorrow is shown plainly as a plan. The published build with a made-up server.
test.use({ baseURL: 'http://localhost:8082' });

const today = localDate(new Date());
const yesterday = addDays(today, -1);
const tomorrow = addDays(today, 1);
const tiny = (iso: string) => `${lt.copy.monthsShort[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

const row = (n: number, over: Record<string, unknown>) => ({
  id: `dddddddd-0000-4000-8000-${String(n).padStart(12, '0')}`, client_id: `seed-${n}`, batch_id: null, local_date: yesterday, meal: 'pietus', name: 'Sriuba',
  reference_food_id: null, food_id: null, off_food_id: null, confidence: 'estimated', method: 'manual', note: null, grams: 300, basis: 'g', ml: null,
  portion_label: null, portion_count: null, kcal: '150', protein_g: '6', fat_g: '4', carbs_g: '20', fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null,
  deleted_at: null, ...over,
});
const seeded = (day = yesterday): DiaryBehaviour => {
  const d = diaryBehaviour();
  d.rows.push(
    row(1, { local_date: day }),
    row(2, { local_date: day, name: 'Duona', grams: 50, kcal: '130' }),
    row(3, { local_date: day, name: 'Kava su pienu', meal: 'pusryciai', grams: null, kcal: null, protein_g: null, fat_g: null, carbs_g: null }),
  );
  return d;
};

async function start(page: Page, diary: DiaryBehaviour) {
  await fakeSupabase(page, foodsBehaviour(), diary, photoBehaviour());
  await page.goto('/');
  await signIn(page);
}

async function expectFits(page: Page) {
  const w = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
  expect(w.c).toBe(360);
  expect(w.s).toBeLessThanOrEqual(360);
  expect(await minFontSize(page)).toBeGreaterThanOrEqual(12);
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll<HTMLElement>('[role=button],[role=radio],[role=checkbox],input,textarea').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.getAttribute('aria-label') || el.textContent?.slice(0, 20) || el.tagName}: ${Math.round(r.width)}×${Math.round(r.height)}`);
      if (r.left < -0.5 || r.right > 360.5) out.push('outside window');
    });
    return out;
  });
  expect(bad, `small or outside: ${bad.join(', ')}`).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`copying a meal, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('"Kaip gruod. N" in two presses, the day shows the copies, "Atšaukti" removes only them', async ({ page }) => {
      const diary = seeded();
      await start(page, diary);
      await expect(page.getByText(lt.live.emptyDayTitle)).toBeVisible();

      // press 1: what will be added is shown, nothing is written yet
      await page.getByRole('button', { name: lt.copy.asDayAria(tiny(yesterday), 'pietūs') }).click();
      await expect(page.getByText(lt.copy.willAdd(2, 'įrašai'))).toBeVisible();
      await expect(page.getByText(new RegExp('≈ 280'))).toBeVisible();
      expect(diary.copyBodies).toHaveLength(0);
      await expectFits(page);
      await shot(page, 'kopija-patvirtinimas', scheme);

      // press 2
      await page.getByRole('button', { name: lt.copy.confirm(2, 'įrašai') }).click();
      await expect(page.getByText(`${lt.copy.done(2, 'įrašai', 'šiandien, pietūs')}`)).toBeVisible();
      expect(diary.copyBodies).toHaveLength(1);
      expect(diary.copyBodies[0]).toMatchObject({ p_local_date: today, p_meal: 'pietus' });
      const copies = diary.rows.filter((r) => r.local_date === today);
      expect(copies.map((r) => r.name)).toEqual(['Sriuba', 'Duona']);
      expect(copies[0]).toMatchObject({ method: 'copy', grams: 300, kcal: '150', eaten_at: null });
      await expect(page.getByText('Sriuba')).toBeVisible();
      await expectFits(page);
      await shot(page, 'kopija-diena', scheme);

      // undo: only the copies go
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByText(lt.live.emptyDayTitle)).toBeVisible();
      expect(diary.rows.filter((r) => r.local_date === today && r.deleted_at === null)).toHaveLength(0);
      expect(diary.rows.filter((r) => r.local_date === yesterday && r.deleted_at === null)).toHaveLength(3);
    });

    test('"Kopijuoti į…" into tomorrow: the panel and the day say plainly it is a plan; no "+" there', async ({ page }) => {
      const diary = seeded(today);
      await start(page, diary);
      await page.getByRole('button', { name: lt.copy.copyToAria('pietūs') }).click();
      await expect(page.getByText(lt.copy.planTag)).toBeVisible();
      await expect(page.getByText(lt.copy.existingNone)).toBeVisible();
      await expectFits(page);
      await shot(page, 'kopija-i-rytoj', scheme);
      await page.getByRole('button', { name: lt.copy.confirm(2, 'įrašai') }).click();
      await expect(page.getByText(`${lt.copy.done(2, 'įrašai', '')}`, { exact: false })).toBeVisible();
      expect(diary.copyBodies[0]).toMatchObject({ p_local_date: tomorrow, p_meal: 'pietus' });

      // a plan does not count into today: the sums of today stay what they were
      await openDayDetails(page);
      await expect(page.getByText(/Suvalgyta\s280\skcal/)).toBeVisible();
      await closeDayDetails(page);
      expect(diary.rows.filter((r) => r.local_date === today && r.deleted_at === null)).toHaveLength(3);

      await page.getByRole('button', { name: lt.day.next }).click();
      await expect(page.getByText(lt.copy.futureBanner)).toBeVisible();
      await expect(page.getByText('Sriuba')).toBeVisible();
      await expect(page.getByRole('button', { name: new RegExp(lt.live.addToMeal) })).toHaveCount(0);
      await expect(page.getByRole('button', { name: lt.photo.button })).toHaveCount(0);
      await expectFits(page);
      await shot(page, 'kopija-planas', scheme);
    });
  });
}

test.describe('copying: plans and quick presses', () => {
  test.use({ viewport: { width: 360, height: 740 } });
  const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  test('a meal planned for tomorrow is shown as an ordinary day when tomorrow comes (no "Planas", "+" is back, the sums count)', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-17T08:00:00Z')); // 10:00 on the 17th in Vilnius
    const diary = seeded('2026-12-17');
    await start(page, diary);
    await page.getByRole('button', { name: lt.copy.copyToAria('pietūs') }).click();
    await page.getByRole('button', { name: lt.copy.confirm(2, 'įrašai') }).click();
    await expect(page.getByText(`${lt.copy.done(2, 'įrašai', '')}`, { exact: false })).toBeVisible();
    expect(diary.copyBodies[0]).toMatchObject({ p_local_date: '2026-12-18', p_meal: 'pietus' });

    await page.clock.setFixedTime(new Date('2026-12-18T08:00:00Z'));
    await comeBack(page);
    await expect(page.getByText(/^Penktadienis, gruodžio\s18\sd\.$/)).toBeVisible();
    await expect(page.getByText('Sriuba')).toBeVisible();
    await expect(page.getByText(lt.copy.futureBanner)).toHaveCount(0);
    await expect(page.getByRole('button', { name: `${lt.live.addToMeal}: ${lt.meals.pietus}` })).toBeVisible();
    await expect(page.getByRole('button', { name: lt.photo.button })).toBeVisible();
    await openDayDetails(page);
    await expect(page.getByText(/Suvalgyta\s280\skcal/)).toBeVisible();
  });

  test('two quick presses on "Pridėti" make ONE copy (one batch id), not two', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-17T08:00:00Z'));
    const diary = seeded('2026-12-16');
    await start(page, diary);
    await page.getByRole('button', { name: lt.copy.asDayAria('gruod. 16', 'pietūs') }).click();
    await page.getByRole('button', { name: lt.copy.confirm(2, 'įrašai') }).dblclick();
    await expect(page.getByText(`${lt.copy.done(2, 'įrašai', 'šiandien, pietūs')}`)).toBeVisible();
    expect(diary.copyBodies.length).toBeGreaterThanOrEqual(1);
    expect(new Set(diary.copyBodies.map((b) => b.p_batch_id)).size).toBe(1);
    expect(diary.rows.filter((r) => r.local_date === '2026-12-17')).toHaveLength(2);
  });
});

