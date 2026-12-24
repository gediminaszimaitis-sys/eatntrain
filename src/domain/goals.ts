// A1 "Pradiniai tikslai": the starting daily targets, from clear formulas (never from AI). Pure code: no React, no Supabase.
// (Plain TypeScript without enums or constructor shortcuts, like the other domain files.)
//
//   BMR  = Mifflin–St Jeor:  10 × kg + 6.25 × cm − 5 × age + 5 (man) | − 161 (woman)
//   TDEE = BMR × activity factor
//   change per day = rate % of body weight per week × kg × 7 700 kcal/kg / 7
//   target kcal = TDEE − change (lose) | TDEE + change (gain) | TDEE (maintain), never below BMR (and inside 500…10 000)
//   protein 1.6 g/kg (lose: 2.0 g/kg), fat 25 % of kcal, carbohydrate = the rest; water 30 ml/kg (to 50 ml)
import { parseDecimal } from '../i18n/format.ts';
import { KCAL_MAX, KCAL_MIN, PROTEIN_MAX } from './targets.ts';

export type Sex = 'female' | 'male';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
export type Goal = 'maintain' | 'lose' | 'gain';

export const SEXES: readonly Sex[] = ['female', 'male'];
export const ACTIVITIES: readonly Activity[] = ['sedentary', 'light', 'moderate', 'active', 'very_active'];
export const GOALS: readonly Goal[] = ['maintain', 'lose', 'gain'];

/** The usual multipliers of the resting energy (SPEC: "ramybės energija × aktyvumo koeficientas"). */
export const ACTIVITY_FACTOR: Record<Activity, number> = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, very_active: 1.9 };

/** Weekly change in % of body weight the person can pick. */
export const RATE_STEPS: readonly number[] = [0.25, 0.5, 0.75, 1];
/** The SPEC safety limit: no target that loses (or gains) faster than 1 % of body weight per week. Cannot be exceeded through the calculation. */
export const MAX_RATE_PCT = 1;
export const DEFAULT_RATE_PCT: Record<Goal, number> = { maintain: 0, lose: 0.5, gain: 0.25 };
/** Rough energy of 1 kg of body weight (SPEC). */
export const KCAL_PER_KG = 7700;

export const PROTEIN_G_PER_KG = 1.6;
export const PROTEIN_G_PER_KG_LOSE = 2.0;
export const FAT_SHARE = 0.25;
export const WATER_ML_PER_KG = 30;
export const WATER_STEP_ML = 50;
export const WATER_MAX_ML = 20000;

export const HEIGHT_MIN = 100;
export const HEIGHT_MAX = 250;
export const WEIGHT_MIN_KG = 20;
export const WEIGHT_MAX_KG = 400;
export const AGE_MIN = 14;
export const AGE_MAX = 110;

export type GoalInputs = {
  heightCm: number;
  birthYear: number;
  sex: Sex;
  activity: Activity;
  weightKg: number;
  goal: Goal;
  /** % of body weight per week; 0 for "maintain". */
  ratePct: number;
};

export type GoalProblem = 'height' | 'birth_year' | 'age' | 'sex' | 'activity' | 'weight' | 'goal' | 'rate';
export type GoalProblems = Partial<Record<GoalProblem, true>>;

const round1 = (n: number): number => Math.round(n * 10) / 10;
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Age from the year of birth only (that is all that is stored). */
export const ageFromBirthYear = (birthYear: number, thisYear: number): number => thisYear - birthYear;

/** The problems of a set of inputs, empty when they can be used. Unknown or missing values are problems, never replaced by guesses. */
export function goalProblems(i: Partial<Record<keyof GoalInputs, unknown>>, thisYear: number): GoalProblems {
  const p: GoalProblems = {};
  if (!isNum(i.heightCm) || i.heightCm < HEIGHT_MIN || i.heightCm > HEIGHT_MAX) p.height = true;
  if (!isNum(i.birthYear) || !Number.isInteger(i.birthYear) || i.birthYear < 1900 || i.birthYear > thisYear) p.birth_year = true;
  else {
    const age = ageFromBirthYear(i.birthYear, thisYear);
    if (age < AGE_MIN || age > AGE_MAX) p.age = true;
  }
  if (i.sex !== 'female' && i.sex !== 'male') p.sex = true;
  if (!ACTIVITIES.includes(i.activity as Activity)) p.activity = true;
  if (!isNum(i.weightKg) || i.weightKg < WEIGHT_MIN_KG || i.weightKg > WEIGHT_MAX_KG) p.weight = true;
  if (!GOALS.includes(i.goal as Goal)) p.goal = true;
  else if (!isNum(i.ratePct)) p.rate = true;
  else if (i.goal === 'maintain' ? i.ratePct !== 0 : i.ratePct <= 0 || i.ratePct > MAX_RATE_PCT) p.rate = true;
  return p;
}

export type Clamp = 'bmr' | 'kcal_min' | 'kcal_max';

export type Calculation = {
  inputs: GoalInputs;
  age: number;
  /** Mifflin–St Jeor, kcal per day (not rounded). */
  bmr: number;
  factor: number;
  tdee: number;
  /** What the chosen rate asks per day (kcal): 0 for maintain. */
  changeKcal: number;
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
  waterMl: number;
  /** The rate that was asked for and the rate the target really gives (% of body weight per week; positive = loss for "lose", gain for "gain"). */
  requestedRatePct: number;
  effectiveRatePct: number;
  /** Why the target is not what the rate asked for: raised to the resting energy, or pushed into the allowed range. */
  clamp: Clamp | null;
};

export const bmrOf = (heightCm: number, weightKg: number, age: number, sex: Sex): number => 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);

/**
 * Protein, fat and carbohydrate for a kcal target. Protein by body weight, fat 25 % of kcal, carbohydrate the rest (grams to 0.1).
 * When protein and fat would not leave room for carbohydrate, protein stays and the fat is cut so that carbohydrate is 0 (never negative).
 * (Only with a tiny kcal for the body weight; if even protein alone exceeds the kcal, protein is cut to the kcal and fat and carbohydrate are 0.)
 */
export function macrosFor(kcal: number, weightKg: number, goal: Goal): { proteinG: number; fatG: number; carbsG: number } {
  let protein = weightKg * (goal === 'lose' ? PROTEIN_G_PER_KG_LOSE : PROTEIN_G_PER_KG);
  if (protein * 4 > kcal) return { proteinG: round1(kcal / 4), fatG: 0, carbsG: 0 };
  let fat = (kcal * FAT_SHARE) / 9;
  if (protein * 4 + fat * 9 > kcal) fat = (kcal - protein * 4) / 9;
  const carbs = Math.max(0, (kcal - protein * 4 - fat * 9) / 4);
  protein = Math.max(0, protein);
  return { proteinG: round1(protein), fatG: round1(Math.max(0, fat)), carbsG: round1(carbs) };
}

export const waterFor = (weightKg: number): number => Math.min(WATER_MAX_ML, Math.round((weightKg * WATER_ML_PER_KG) / WATER_STEP_ML) * WATER_STEP_ML);

/** How fast a kcal target changes the body weight compared with the energy use: % of body weight per week (positive = loses weight). */
export const weeklyLossPct = (tdee: number, kcal: number, weightKg: number): number => (((tdee - kcal) * 7) / KCAL_PER_KG / weightKg) * 100;

/**
 * The targets. Throws on inputs that goalProblems refuses (the screen validates first); the result is always inside what the database accepts.
 * "Lose" can never go below the resting energy: the target is raised to it and `clamp` says so (the real rate is in `effectiveRatePct`).
 */
export function calculateTargets(inputs: GoalInputs, thisYear: number): Calculation {
  if (Object.keys(goalProblems(inputs, thisYear)).length > 0) throw new Error('goal inputs not usable');
  const age = ageFromBirthYear(inputs.birthYear, thisYear);
  const bmr = bmrOf(inputs.heightCm, inputs.weightKg, age, inputs.sex);
  const factor = ACTIVITY_FACTOR[inputs.activity];
  const tdee = bmr * factor;
  const changeKcal = inputs.goal === 'maintain' ? 0 : (inputs.ratePct / 100) * inputs.weightKg * (KCAL_PER_KG / 7);
  const raw = inputs.goal === 'lose' ? tdee - changeKcal : inputs.goal === 'gain' ? tdee + changeKcal : tdee;
  // lose: rounded UP, so that rounding can never make the loss pass the chosen rate (and so the 1 % limit)
  let kcal = inputs.goal === 'lose' ? Math.ceil(raw - 1e-9) : Math.round(raw);
  let clamp: Clamp | null = null;
  if (inputs.goal === 'lose' && raw < bmr) {
    kcal = Math.ceil(bmr);
    clamp = 'bmr';
  } else if (inputs.goal === 'lose') {
    kcal = Math.max(kcal, Math.ceil(bmr)); // rounding never takes it under the resting energy
  }
  if (kcal < KCAL_MIN) {
    kcal = KCAL_MIN;
    clamp = 'kcal_min';
  } else if (kcal > KCAL_MAX) {
    kcal = KCAL_MAX;
    clamp = 'kcal_max';
  }
  const macros = macrosFor(kcal, inputs.weightKg, inputs.goal);
  const signed = weeklyLossPct(tdee, kcal, inputs.weightKg);
  const effective = inputs.goal === 'maintain' ? 0 : inputs.goal === 'lose' ? signed : -signed;
  return {
    inputs, age, bmr, factor, tdee, changeKcal, kcal, ...macros, waterMl: waterFor(inputs.weightKg),
    requestedRatePct: inputs.ratePct, effectiveRatePct: Math.round(Math.max(0, effective) * 100) / 100, clamp,
  };
}

/** The numbers a person may change by hand before confirming. */
export type TargetValues = { kcal: number; proteinG: number; fatG: number; carbsG: number; waterMl: number };

export const valuesOf = (c: Calculation): TargetValues => ({ kcal: c.kcal, proteinG: c.proteinG, fatG: c.fatG, carbsG: c.carbsG, waterMl: c.waterMl });
export const sameValues = (a: TargetValues, b: TargetValues): boolean => a.kcal === b.kcal && a.proteinG === b.proteinG && a.fatG === b.fatG && a.carbsG === b.carbsG && a.waterMl === b.waterMl;

export type EditTexts = { kcal: string; protein: string; fat: string; carbs: string; water: string };
export type EditProblem = 'kcal' | 'protein' | 'fat' | 'carbs' | 'water';
export const editTextsOf = (v: TargetValues): EditTexts => ({ kcal: String(v.kcal), protein: String(v.proteinG).replace('.', ','), fat: String(v.fatG).replace('.', ','), carbs: String(v.carbsG).replace('.', ','), water: String(v.waterMl) });

/** What was typed in the five result fields. Each must be filled and inside the same limits as the database (kcal whole 500…10 000; grams 0…999 with one decimal; water whole 0…20 000 ml). */
export function parseEdits(t: EditTexts): { ok: true; values: TargetValues } | { ok: false; problems: Partial<Record<EditProblem, true>> } {
  const problems: Partial<Record<EditProblem, true>> = {};
  const kcal = parseDecimal(t.kcal.trim());
  if (kcal === null || !Number.isInteger(kcal) || kcal < KCAL_MIN || kcal > KCAL_MAX) problems.kcal = true;
  const grams = (text: string): number | null => {
    const n = parseDecimal(text.trim());
    return n === null || n > PROTEIN_MAX ? null : round1(n);
  };
  const protein = grams(t.protein);
  const fat = grams(t.fat);
  const carbs = grams(t.carbs);
  if (protein === null) problems.protein = true;
  if (fat === null) problems.fat = true;
  if (carbs === null) problems.carbs = true;
  const water = parseDecimal(t.water.trim());
  if (water === null || !Number.isInteger(water) || water > WATER_MAX_ML) problems.water = true;
  if (Object.keys(problems).length > 0) return { ok: false, problems };
  return { ok: true, values: { kcal: kcal as number, proteinG: protein as number, fatG: fat as number, carbsG: carbs as number, waterMl: water as number } };
}

export type EditWarnings = {
  /** The typed kcal is under the resting energy. */
  belowBmr: boolean;
  /** The typed kcal would lose more than 1 % of body weight per week compared with the energy use (a warning, not a block). */
  fasterThanLimit: boolean;
  /** The grams and kcal do not fit together (4·protein + 9·fat + 4·carbs differs from kcal by more than 10 %). */
  macrosDiffer: boolean;
};

/** Warnings for the typed numbers. A person may choose their own numbers; the screen only warns. */
export function warningsFor(c: Calculation, v: TargetValues): EditWarnings {
  const fromMacros = v.proteinG * 4 + v.fatG * 9 + v.carbsG * 4;
  return {
    belowBmr: v.kcal < Math.floor(c.bmr),
    fasterThanLimit: weeklyLossPct(c.tdee, v.kcal, c.inputs.weightKg) > MAX_RATE_PCT + 1e-9,
    macrosDiffer: Math.abs(fromMacros - v.kcal) > v.kcal * 0.1,
  };
}

/** What is saved about how an automatic target was made (small, numbers and three short words; the database allows 2 000 characters). */
export type TargetInputsJson = {
  weight_g: number;
  height_cm: number;
  age: number;
  sex: Sex;
  activity: Activity;
  goal: Goal;
  rate_pct: number;
  bmr: number;
  tdee: number;
};
export function inputsJson(c: Calculation): TargetInputsJson {
  return {
    weight_g: Math.round(c.inputs.weightKg * 1000), height_cm: c.inputs.heightCm, age: c.age, sex: c.inputs.sex, activity: c.inputs.activity, goal: c.inputs.goal,
    rate_pct: c.inputs.ratePct, bmr: Math.round(c.bmr), tdee: Math.round(c.tdee),
  };
}

/**
 * Whether the weight typed in the form is added as a new weight record. Not when the latest record is from today and says the same:
 * a second tap, or a recalculation the same day, must not stack identical records.
 */
export function shouldRecordWeight(latest: { grams: number; localDate: string } | null, grams: number, today: string): boolean {
  return !(latest !== null && latest.localDate === today && latest.grams === grams);
}

/** Parses the weight typed in kg ("82,4") into kg with one decimal; null when it is not a number. */
export function parseWeightKg(text: string): number | null {
  const n = parseDecimal(text.trim());
  return n === null ? null : round1(n);
}
