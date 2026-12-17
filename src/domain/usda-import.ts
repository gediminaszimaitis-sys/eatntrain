// Turns the nutrient list of one USDA FoodData Central food into the eight values per 100 g the app stores.
// Pure and self-contained (erasable TypeScript only), so the import script and the tests run the same code.
//
// Rules (decided with the owner, docs/SPRENDIMAI.md):
//  - energy: kcal field 1008 first, then "Atwater Specific" 2048, then "Atwater General" 2047. kJ is never turned
//    into kcal. No kcal field at all -> null. `energyField` says which one was used.
//  - fat: 1004, else "Total fat (NLEA)" 1085. fibre: 1079, else AOAC 2033. sugar: 2000, else "Sugars, Total" 1063.
//  - carbohydrate: USDA gives "by difference" (1005), which INCLUDES fibre. EU labels do not. We store
//    carbs = by_difference - fibre. A negative result down to -0.5 g is rounding noise and becomes 0; anything
//    lower is an inconsistency: carbs stay null and the food goes to the issues list. By difference = 0 means 0
//    even if fibre is unknown; any other by-difference value with unknown fibre cannot be converted -> null + issue.
//  - salt (g) = sodium (mg) * 2.5 / 1000. Unknown sodium stays null.
//  - nothing is silently "fixed": a value that would break a database rule is reported, not changed.

export type UsdaAmounts = Readonly<Record<number, number | null | undefined>>;

export type Per100 = {
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null; // EU style: without fibre
  fiber: number | null;
  sugar: number | null;
  satFat: number | null;
  salt: number | null;
};

export type UsdaConversion = {
  values: Per100;
  /** USDA "carbohydrate by difference" as published (includes fibre); null when absent. Kept for audit. */
  carbsByDifference: number | null;
  sodiumMg: number | null;
  /** which USDA nutrient ids were used, per value */
  fields: { kcal: number | null; fat: number | null; fiber: number | null; sugar: number | null };
  /** problems found: the food must not be imported until each one is resolved */
  issues: string[];
};

const num = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function first(a: UsdaAmounts, ids: readonly number[]): { id: number | null; value: number | null } {
  for (const id of ids) {
    const value = num(a[id]);
    if (value !== null) return { id, value };
  }
  return { id: null, value: null };
}

/** Decimal-safe rounding to `d` places (avoids 0.1 + 0.2 style noise in the output). */
export const round = (v: number, d: number): number => Number(`${Math.round(Number(`${v}e${d}`))}e${-d}`);

export function convertUsdaFood(a: UsdaAmounts): UsdaConversion {
  const issues: string[] = [];
  const energy = first(a, [1008, 2048, 2047]);
  const fat = first(a, [1004, 1085]);
  const fiber = first(a, [1079, 2033]);
  const sugar = first(a, [2000, 1063]);
  const protein = num(a[1003]);
  const satFat = num(a[1258]);
  const sodiumMg = num(a[1093]);
  const byDifference = num(a[1005]);

  let carbs: number | null = null;
  if (byDifference === null) {
    if (num(a[1050]) !== null) issues.push('Angliavandeniai tik „by summation“ (1050): neaišku, ar su skaidulomis; paliekama null');
  } else {
    let bd = byDifference;
    if (bd < 0 && bd >= -0.5) bd = 0; // rounding noise
    if (bd < 0) {
      issues.push(`Angliavandeniai by difference ${byDifference} g yra neigiami (daugiau nei 0,5 g)`);
    } else if (fiber.value !== null) {
      const d = round(bd - fiber.value, 3);
      if (d >= 0) carbs = d;
      else if (d >= -0.5) carbs = 0; // small rounding difference
      else issues.push(`Skaidulos ${fiber.value} g viršija angliavandenius by difference ${byDifference} g daugiau nei 0,5 g`);
    } else if (bd === 0) {
      carbs = 0;
    } else {
      issues.push(`Skaidulos nežinomos, o angliavandeniai by difference ${byDifference} g (su skaidulomis): negalima paversti, paliekama null`);
    }
  }

  const salt = sodiumMg === null ? null : round((sodiumMg * 2.5) / 1000, 3);
  const values: Per100 = {
    kcal: energy.value === null ? null : round(energy.value, 1),
    protein: protein === null ? null : round(protein, 3),
    fat: fat.value === null ? null : round(fat.value, 3),
    carbs: carbs === null ? null : round(carbs, 3),
    fiber: fiber.value === null ? null : round(fiber.value, 3),
    sugar: sugar.value === null ? null : round(sugar.value, 3),
    satFat: satFat === null ? null : round(satFat, 3),
    salt,
  };

  // the same rules as the database (public.per100_valid); reported, never repaired
  const v = values;
  if (v.sugar !== null && v.carbs !== null && v.sugar > v.carbs + 0.5) issues.push(`Cukrus ${v.sugar} g didesnis už angliavandenius ${v.carbs} g (+0,5)`);
  if (v.satFat !== null && v.fat !== null && v.satFat > v.fat + 0.5) issues.push(`Sočiosios ${v.satFat} g didesnės už riebalus ${v.fat} g (+0,5)`);
  if ((v.protein ?? 0) + (v.fat ?? 0) + (v.carbs ?? 0) > 100.5) issues.push('Baltymai + riebalai + angliavandeniai viršija 100,5 g');
  for (const [k, x] of Object.entries(v)) {
    if (x !== null && (x < 0 || x > (k === 'kcal' ? 1000 : 100))) issues.push(`Vertė ${k}=${x} už leistinų ribų`);
  }

  return {
    values,
    carbsByDifference: byDifference,
    sodiumMg,
    fields: { kcal: energy.id, fat: fat.id, fiber: fiber.id, sugar: sugar.id },
    issues,
  };
}
