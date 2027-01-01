import type { Nullable } from './nutrition';

/** One row of public.reference_foods (USDA), as the API sends it. Numbers may arrive as numbers or strings. */
export type ReferenceFoodRow = {
  id: string;
  source: string;
  name: string;
  kcal_per100: number | string | null;
  protein_g_per100: number | string | null;
  fat_g_per100: number | string | null;
  carbs_g_per100: number | string | null;
  fiber_g_per100: number | string | null;
  sugar_g_per100: number | string | null;
  sat_fat_g_per100: number | string | null;
  salt_g_per100: number | string | null;
  note: string | null;
  doubtful: boolean;
  source_version: string;
};

/** The columns the app asks for (no search text, no import bookkeeping). */
export const REFERENCE_FOOD_COLUMNS =
  'id,source,name,kcal_per100,protein_g_per100,fat_g_per100,carbs_g_per100,fiber_g_per100,sugar_g_per100,sat_fat_g_per100,salt_g_per100,note,doubtful,source_version';

export type ReferenceFood = {
  id: string;
  name: string;
  /** 'own' = the person's own product (public.foods); `own` then says where its values came from. */
  source: 'usda' | 'own' | 'off';
  own?: import('./own-food.ts').OwnMeta;
  /** Open Food Facts (source 'off'): where the copy comes from and how it is marked. */
  off?: import('./off-food.ts').OffMeta;
  /** Open Food Facts: the automatic Lithuanian name (null / missing = none). */
  nameLtAuto?: string | null;
  sourceVersion: string;
  note: string | null;
  doubtful: boolean;
  /** The product's one unit: values per 100 g ('g', also all of USDA) or per 100 ml ('ml'). Missing = 'g'. */
  basis?: 'g' | 'ml';
  /** All values per 100 g (per 100 ml when basis is 'ml'). Unknown is null, never 0. Carbohydrates are without fibre. */
  per100: {
    kcal: Nullable;
    protein: Nullable;
    fat: Nullable;
    carbs: Nullable;
    fiber: Nullable;
    sugar: Nullable;
    satFat: Nullable;
    salt: Nullable;
  };
};

/** null stays null (unknown); only a real finite number becomes a number. */
export function toNumberOrNull(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** The unit of a product (grams when not said). */
export const foodBasis = (f: { basis?: 'g' | 'ml' }): 'g' | 'ml' => (f.basis === 'ml' ? 'ml' : 'g');

export function toReferenceFood(row: ReferenceFoodRow): ReferenceFood {
  const note = row.note?.trim();
  return {
    id: row.id,
    name: row.name,
    source: 'usda',
    sourceVersion: row.source_version,
    note: note ? note : null,
    doubtful: row.doubtful === true,
    per100: {
      kcal: toNumberOrNull(row.kcal_per100),
      protein: toNumberOrNull(row.protein_g_per100),
      fat: toNumberOrNull(row.fat_g_per100),
      carbs: toNumberOrNull(row.carbs_g_per100),
      fiber: toNumberOrNull(row.fiber_g_per100),
      sugar: toNumberOrNull(row.sugar_g_per100),
      satFat: toNumberOrNull(row.sat_fat_g_per100),
      salt: toNumberOrNull(row.salt_g_per100),
    },
  };
}
