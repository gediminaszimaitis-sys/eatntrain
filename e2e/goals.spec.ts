import { expect, test, type Page } from '@playwright/test';

import { calculateTargets, type GoalInputs } from '../src/domain/goals';
import { lt } from '../src/i18n/lt';
import { accountBehaviour, type AccountBehaviour } from './fake-account-server';
import { diaryBehaviour } from './fake-diary-server';
import { fakeSupabase, foodsBehaviour, signIn } from './fake-supabase';
import { minFontSize, openDayDetails, shot, vilniusDay } from './helpers';

// A1: "Apskaičiuoti tikslus" in Profilis, with a made-up server behind the published build.
test.use({ baseURL: 'http://localhost:8082' });

const TODAY = vilniusDay();
const YEAR = Number(TODAY.slice(0, 4));
const U = 'aaaaaaaa-0000-4000-8000-000000000001';
// a made-up man: 180 cm, born 1990, 80 kg, moderate activity, loses 0.5 % a week
const MAN: GoalInputs = { heightCm: 180, birthYear: 1990, sex: 'male', activity: 'moderate', weightKg: 80, goal: 'lose', ratePct: 0.5 };
const CALC = calculateTargets(MAN, YEAR);

async function start(page: Page, account: Partial<AccountBehaviour> = {}) {
  const state = accountBehaviour(account);
  await fakeSupabase(page, foodsBehaviour(), diaryBehaviour(), undefined, state);
  await page.goto('/profilis');
  await signIn(page);
  await expect(page.getByRole('button', { name: lt.goalCalc.start })).toBeVisible();
  return state;
}

async function expectFits(page: Page) {
  const w = await page.evaluate(() => ({ c: document.documentElement.clientWidth, s: document.documentElement.scrollWidth }));
  expect(w.c).toBe(360);
  expect(w.s).toBeLessThanOrEqual(360);
  expect(await minFontSize(page)).toBeGreaterThanOrEqual(12);
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll<HTMLElement>('[role=button],[role=tab],[role=radio],input').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.getAttribute('aria-label') || el.textContent?.slice(0, 20) || el.tagName}: ${Math.round(r.width)}×${Math.round(r.height)}`);
    });
    return out;
  });
  expect(bad, `small controls:\n${bad.join('\n')}`).toEqual([]);
}

// a chosen chip has a check mark before its words, so the name is matched after anything that is not a letter or a digit
const radio = (page: Page, name: string) => page.getByRole('radio').filter({ hasText: new RegExp(`^[^\\p{L}\\d]*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'u') });

/** Fills the form like the made-up man (activity/goal by their words) and presses "Apskaičiuoti". */
async function fillAndCalculate(page: Page, over: { height?: string; birthYear?: string; weight?: string; activity?: string; rate?: string; goal?: string } = {}) {
  await page.getByLabel(lt.goalCalc.height).fill(over.height ?? '180');
  await page.getByLabel(lt.goalCalc.birthYear).fill(over.birthYear ?? '1990');
  await page.getByLabel(lt.goalCalc.weight).fill(over.weight ?? '80');
  await radio(page, lt.goalCalc.sexes.male).click();
  await radio(page, over.activity ?? lt.goalCalc.activities.moderate).click();
  await radio(page, over.goal ?? lt.goalCalc.goalOptions.lose).click();
  if (over.rate) await radio(page, lt.goalCalc.rateOption(over.rate)).click();
  await page.getByRole('button', { name: lt.goalCalc.calculate, exact: true }).click();
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`goal calculator, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    test('form → numbers with how they were made → change one by hand → confirm: profile, weight and target are written, in that order; Diena shows the new goal', async ({ page }) => {
      const account = await start(page);
      await page.getByRole('button', { name: lt.goalCalc.start }).click();
      await expect(page.getByLabel(lt.goalCalc.height)).toBeVisible(); // empty profile: nothing is guessed
      await expect(page.getByLabel(lt.goalCalc.height)).toHaveValue('');
      await shot(page, 'tikslai-forma', scheme);
      await expectFits(page);
      await fillAndCalculate(page);
      // the result
      await expect(page.getByText(lt.goalCalc.unsavedNote)).toBeVisible();
      await expect(page.getByLabel(lt.goalCalc.kcal)).toHaveValue(String(CALC.kcal));
      await expect(page.getByLabel(lt.goalCalc.protein)).toHaveValue(String(CALC.proteinG).replace('.', ','));
      await expect(page.getByLabel(lt.goalCalc.water)).toHaveValue(String(CALC.waterMl));
      await expect(page.getByText(/Mifflin–St Jeor formulę/)).toBeVisible();
      await expect(page.getByText(/Mažinant 0,5 % kūno svorio per savaitę/)).toBeVisible();
      await expect(page.getByText(lt.goalCalc.medical)).toBeVisible();
      await shot(page, 'tikslai-rezultatas', scheme);
      await expectFits(page);
      // NOTHING is saved yet
      expect(account.goalWrites).toEqual([]);
      expect(account.targets).toHaveLength(1);
      // one number by hand
      await page.getByLabel(lt.goalCalc.kcal).fill('2200');
      await expect(page.getByText(lt.goalCalc.edited)).toBeVisible();
      await page.getByRole('button', { name: lt.goalCalc.confirm, exact: true }).click();
      await expect(page.getByText(new RegExp(lt.goalCalc.doneTitle))).toBeVisible();
      await shot(page, 'tikslai-issaugota', scheme);
      expect(account.goalWrites).toEqual(['profile', 'weight', 'targets']);
      expect(account.profiles).toEqual([expect.objectContaining({ user_id: U, height_cm: 180, birth_year: 1990, sex: 'male', activity: 'moderate', goal: 'lose', goal_rate_pct: 0.5 })]);
      expect(account.measurements).toEqual([expect.objectContaining({ kind: 'weight', amount: 80000, local_date: TODAY })]);
      const row = account.targets.find((t) => t.valid_from === TODAY)!;
      expect(row).toMatchObject({ kcal: 2200, protein_g: CALC.proteinG, fat_g: CALC.fatG, carbs_g: CALC.carbsG, water_ml: CALC.waterMl, reason: lt.goalCalc.reasonEdited, source: 'manual' });
      expect(row.inputs).toMatchObject({ weight_g: 80000, height_cm: 180, age: YEAR - 1990, sex: 'male', activity: 'moderate', goal: 'lose', rate_pct: 0.5, bmr: Math.round(CALC.bmr), tdee: Math.round(CALC.tdee) });
      expect(account.targets.find((t) => t.valid_from === '2026-01-01')!.kcal).toBe(2300); // earlier days keep theirs
      // the manual card above shows the new goal, and Diena counts against it
      await expect(page.getByLabel(lt.goals.kcalLabel)).toHaveValue('2200');
      await page.getByRole('tab', { name: lt.tabs.day }).click();
      await openDayDetails(page);
      await expect(page.getByText(/Suvalgyta.*iš.*2\s?200/)).toBeVisible();
    });

    test('an untouched calculation is saved as automatic with the formula in the reason', async ({ page }) => {
      const account = await start(page);
      await page.getByRole('button', { name: lt.goalCalc.start }).click();
      await fillAndCalculate(page);
      await page.getByRole('button', { name: lt.goalCalc.confirm, exact: true }).click();
      await expect(page.getByText(new RegExp(lt.goalCalc.doneTitle))).toBeVisible();
      const row = account.targets.find((t) => t.valid_from === TODAY)!;
      expect(row).toMatchObject({ kcal: CALC.kcal, source: 'auto', reason: 'Apskaičiuota: Mifflin–St Jeor × 1,55, mažinti 0,5 %/sav.' });
    });

    test('"Atšaukti" in the result saves nothing', async ({ page }) => {
      const account = await start(page);
      await page.getByRole('button', { name: lt.goalCalc.start }).click();
      await fillAndCalculate(page);
      await expect(page.getByText(lt.goalCalc.unsavedNote)).toBeVisible();
      await page.getByRole('button', { name: lt.goalCalc.cancel, exact: true }).click();
      await expect(page.getByRole('button', { name: lt.goalCalc.start })).toBeVisible();
      expect(account.goalWrites).toEqual([]);
      expect(account.profiles).toEqual([]);
      expect(account.measurements).toEqual([]);
      expect(account.targets).toHaveLength(1);
    });

    test('empty or wrong answers are explained, and nothing is calculated', async ({ page }) => {
      await start(page);
      await page.getByRole('button', { name: lt.goalCalc.start }).click();
      await page.getByRole('button', { name: lt.goalCalc.calculate, exact: true }).click();
      for (const text of [lt.goalCalc.errHeight, lt.goalCalc.errBirthYear, lt.goalCalc.errWeight, lt.goalCalc.errSex, lt.goalCalc.errActivity, lt.goalCalc.errGoal]) {
        await expect(page.getByText(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeVisible();
      }
      await shot(page, 'tikslai-klaidos', scheme);
      await expectFits(page);
      await expect(page.getByText(lt.goalCalc.unsavedNote)).toHaveCount(0);
      // a too fast rate cannot even be picked: the steps stop at 1 %
      await radio(page, lt.goalCalc.goalOptions.lose).click();
      await expect(radio(page, lt.goalCalc.rateOption('1'))).toBeVisible();
      await expect(page.getByRole('radio', { name: /^1,25 %|^2 %/ })).toHaveCount(0);
      // a weight outside 20…400 kg
      await page.getByLabel(lt.goalCalc.weight).fill('19');
      await page.getByRole('button', { name: lt.goalCalc.calculate, exact: true }).click();
      await expect(page.getByText(new RegExp(lt.goalCalc.errWeight))).toBeVisible();
    });

    test('a fast rate on a small energy use: the target stays at the resting energy, and it is said plainly', async ({ page }) => {
      const heavy: GoalInputs = { heightCm: 170, birthYear: 1976, sex: 'male', activity: 'sedentary', weightKg: 100, goal: 'lose', ratePct: 1 };
      const calc = calculateTargets(heavy, YEAR);
      expect(calc.clamp).toBe('bmr');
      await start(page);
      await page.getByRole('button', { name: lt.goalCalc.start }).click();
      await fillAndCalculate(page, { height: '170', birthYear: '1976', weight: '100', activity: lt.goalCalc.activities.sedentary, rate: '1' });
      await expect(page.getByLabel(lt.goalCalc.kcal)).toHaveValue(String(calc.kcal));
      await expect(page.getByText(/nepasiekiamas nesumažinus kalorijų žemiau ramybės energijos/)).toBeVisible();
      await shot(page, 'tikslai-riba', scheme);
      await expectFits(page);
      // typing a lower number by hand is only warned about
      await page.getByLabel(lt.goalCalc.kcal).fill('1000');
      await expect(page.getByText(/mažesnės už ramybės energiją/)).toBeVisible();
      await expect(page.getByText(lt.goalCalc.warnFaster)).toBeVisible();
      await expect(page.getByRole('button', { name: lt.goalCalc.confirm, exact: true })).toBeEnabled();
    });

    test('a failure in the last step: what is saved is said, nothing is doubled by a retry', async ({ page }) => {
      const account = await start(page, { failStep: 'targets' });
      await page.getByRole('button', { name: lt.goalCalc.start }).click();
      await fillAndCalculate(page);
      await page.getByRole('button', { name: lt.goalCalc.confirm, exact: true }).click();
      await expect(page.getByText(new RegExp(lt.goalCalc.failTargets))).toBeVisible();
      await shot(page, 'tikslai-klaida-saugant', scheme);
      expect(account.profiles).toHaveLength(1);
      expect(account.measurements).toHaveLength(1);
      expect(account.targets).toHaveLength(1); // the old goal only
      account.failStep = null;
      await page.getByRole('button', { name: lt.goalCalc.confirm, exact: true }).click();
      await expect(page.getByText(new RegExp(lt.goalCalc.doneTitle))).toBeVisible();
      expect(account.profiles).toHaveLength(1);
      expect(account.measurements).toHaveLength(1); // the same client id: no second weight
      expect(account.targets.filter((t) => t.valid_from === TODAY)).toHaveLength(1);
    });

    test('a failure in the weight step: the target is not written at all; the retry finishes', async ({ page }) => {
      const account = await start(page, { failStep: 'weight' });
      await page.getByRole('button', { name: lt.goalCalc.start }).click();
      await fillAndCalculate(page);
      await page.getByRole('button', { name: lt.goalCalc.confirm, exact: true }).click();
      await expect(page.getByText(new RegExp(lt.goalCalc.failWeight))).toBeVisible();
      expect(account.targets).toHaveLength(1);
      expect(account.goalWrites).toEqual(['profile', 'weight']);
      account.failStep = null;
      await page.getByRole('button', { name: lt.goalCalc.confirm, exact: true }).click();
      await expect(page.getByText(new RegExp(lt.goalCalc.doneTitle))).toBeVisible();
      expect(account.measurements).toHaveLength(1);
      expect(account.targets.find((t) => t.valid_from === TODAY)).toBeTruthy();
    });

    test('the form is filled from the profile and the latest weight; the same weight today is not recorded twice', async ({ page }) => {
      const account = await start(page, {
        profiles: [{ user_id: U, height_cm: 180, birth_year: 1990, sex: 'male', activity: 'moderate', goal: 'lose', goal_rate_pct: 0.75 }],
        measurements: [{ id: 'eeeeeeee-0000-4000-8000-000000000001', kind: 'weight', amount: 80000, local_date: TODAY, measured_at: new Date().toISOString(), client_id: 'ffffffff-0000-4000-8000-000000000001', deleted_at: null }],
      });
      await page.getByRole('button', { name: lt.goalCalc.start }).click();
      await expect(page.getByLabel(lt.goalCalc.height)).toHaveValue('180');
      await expect(page.getByLabel(lt.goalCalc.birthYear)).toHaveValue('1990');
      await expect(page.getByLabel(lt.goalCalc.weight)).toHaveValue('80');
      await expect(radio(page, lt.goalCalc.activities.moderate)).toHaveAttribute('aria-checked', 'true');
      await expect(radio(page, lt.goalCalc.rateOption('0,75'))).toHaveAttribute('aria-checked', 'true');
      await page.getByRole('button', { name: lt.goalCalc.calculate, exact: true }).click();
      await page.getByRole('button', { name: lt.goalCalc.confirm, exact: true }).click();
      await expect(page.getByText(new RegExp(lt.goalCalc.doneTitle))).toBeVisible();
      expect(account.goalWrites).toEqual(['profile', 'targets']); // the weight is the same as today's record: not added again
      expect(account.measurements).toHaveLength(1);
      expect(account.profiles).toHaveLength(1); // changed, not doubled
      expect(account.profiles[0]).toMatchObject({ goal: 'lose', goal_rate_pct: 0.75 });
    });
  });
}
