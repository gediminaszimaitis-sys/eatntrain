// Reading and writing the diary through Supabase. The app logs only through the database function log_meal;
// it changes an entry only with the allowed columns (grams, portion, meal, deleted_at).
// (Plain TypeScript without enums or constructor shortcuts, so the database test can run this file as it is.)
import type { CopyPreviewRow } from '../domain/copy.ts';
import {
  DIARY_ENTRY_COLUMNS,
  toDayTotals,
  toDiaryEntry,
  toPortion,
  toRecentFood,
  type Amount,
  type Confidence,
  type DayTotals,
  type DayTotalsRow,
  type DiaryEntry,
  type DiaryEntryRow,
  type Meal,
  type Portion,
  type PortionRow,
  type RecentFood,
  type RecentFoodRow,
} from '../domain/diary.ts';

/** Why a request failed. The screen shows a different message for each. */
export type DiaryErrorKind = 'offline' | 'auth' | 'failed' | 'conflict';
/** Why a 'failed' request failed, when the database said so: an amount in the wrong unit, or a change of an entry's unit. */
export type DiaryErrorReason =
  | 'unit_mismatch'
  | 'unit_cannot_change'
  | 'source_not_found'
  // a recipe was logged (log_meal with recipe_id): the database's own clear refusals
  | 'portion_count_out_of_range'
  | 'grams_out_of_range'
  | 'amount_too_large'
  | 'recipe_empty'
  | 'recipe_values_impossible'
  | 'recipe_not_found';

export class DiaryError extends Error {
  kind: DiaryErrorKind;
  /** The entry that already exists, for 'conflict' (the same client_id was used for something else). */
  existing: DiaryEntry | null;
  reason: DiaryErrorReason | null;
  constructor(kind: DiaryErrorKind, existing: DiaryEntry | null = null, reason: DiaryErrorReason | null = null) {
    super(kind);
    this.name = 'DiaryError';
    this.kind = kind;
    this.existing = existing;
    this.reason = reason;
  }
}

/** The AI's per 100 g guess for something that is not in the product table (only ever stored as "Neaišku"). */
export type GuessPer100 = { kcal: number; protein_g: number; fat_g: number; carbs_g: number };
export type ProductLogItem = { clientId: string; referenceFoodId: string; amount: Amount; confidence?: Confidence; aiGramsEstimate?: number | null; eatenFraction?: number | null };
/** The amount of a product that has its own unit: grams for food, ml for a drink. Never both; 1 ml is not 1 g. */
export type Quantity = { grams: number; ml?: undefined } | { ml: number; grams?: undefined };
const qty = (q: Quantity) => (q.ml !== undefined ? { ml: q.ml } : { grams: q.grams });
/** One of the person's OWN products (foods.id): goes to log_meal as food_id, never as reference_food_id. */
export type OwnLogItem = Quantity & { clientId: string; foodId: string; confidence?: Confidence; aiGramsEstimate?: number | null; eatenFraction?: number | null };
/** A product copied from Open Food Facts (off_foods.id): grams or ml (by the product's unit); the server copies the values and caps the status at "Įvertinta". */
export type OffLogItem = Quantity & { clientId: string; offFoodId: string; confidence?: Confidence; eatenFraction?: number | null };
/**
 * One of the person's OWN recipes (recipes.id), logged by grams OR by servings (portion_count). Name, values and the claim ("Patikrinta"
 * and so on) come from the server (recipe_per100), never from the app.
 */
export type RecipeLogItem = { clientId: string; recipeId: string } & ({ grams: number; portionCount?: undefined } | { portionCount: number; grams?: undefined });
/** R2 2d: the parts of one prepared dish are separate entries that share dishId and dishName (both or none). */
export type DishPart = { dishId?: string; dishName?: string };
export type LogItem = DishPart & (
  | RecipeLogItem
  | ProductLogItem
  | OwnLogItem
  | OffLogItem
  // no product in the table: only a name, grams and (maybe) the AI's guess; the database always stores it as "unclear"
  | (Quantity & { clientId: string; referenceFoodId: null; name: string; aiGramsEstimate?: number | null; eatenFraction?: number | null; guess?: GuessPer100 | null }));
/** One prepared dish of one day and meal: its parts are the not deleted entries with this dish id on that day and meal. */
export type DishRef = { dishId: string; localDate: string; meal: Meal };
export type CopyRequest = { batchId: string; sourceIds: string[]; localDate: string; meal: Meal | null };
export type LogRequest = { batchId: string; localDate: string; meal: Meal; items: LogItem[]; method?: 'manual' | 'photo' | 'barcode' | 'claude'; aiModel?: string | null };

export type DiaryApi = {
  /** Logs foods, all or none. Sending the same client ids again never makes a second entry. Throws DiaryError. */
  logMeal(request: LogRequest): Promise<DiaryEntry[]>;
  /** The not deleted entries of one day (oldest first) and the day's sums. Throws DiaryError. */
  day(localDate: string): Promise<{ entries: DiaryEntry[]; totals: DayTotals }>;
  /** One entry (also a deleted one), or null. */
  entry(id: string): Promise<DiaryEntry | null>;
  /** A person's own correction: grams by hand (the portion is cleared) or a portion and count, and/or the meal. */
  updateEntry(id: string, change: { amount?: Amount; meal?: Meal }): Promise<DiaryEntry>;
  /** Deletes (true) or brings back (false) an entry; nothing is ever removed for good. */
  setDeleted(id: string, deleted: boolean): Promise<DiaryEntry>;
  /** Deletes every not yet deleted entry of one meal (one batch) with ONE update. Returns how many it deleted. */
  deleteBatch(batchId: string): Promise<number>;
  /**
   * Deletes every not yet deleted part of a dish (that day and meal) with ONE update and says when (`deletedAt`) and how many.
   * Doing it again deletes nothing more.
   */
  deleteDish(dish: DishRef): Promise<{ count: number; deletedAt: string }>;
  /** Brings back exactly the parts `deleteDish` deleted at `deletedAt` (a part deleted earlier by itself stays deleted) with ONE update. Returns how many. */
  restoreDish(dish: DishRef, deletedAt: string): Promise<number>;
  /** Which of the entries can be copied and which would lose the link to their product (its unit changed). Throws DiaryError. */
  copyPreview(sourceIds: string[]): Promise<CopyPreviewRow[]>;
  /**
   * Puts a copy of the given entries into a day (all or none; the same batch id again gives the same copies, no duplicates).
   * `meal` null: every entry stays in its own meal. Throws DiaryError (reason 'source_not_found': an entry is gone or deleted).
   */
  copyEntries(request: CopyRequest): Promise<DiaryEntry[]>;
  recent(limit?: number): Promise<RecentFood[]>;
  frequent(limit?: number): Promise<RecentFood[]>;
  /** The shared portions of a product. */
  portions(referenceFoodId: string): Promise<Portion[]>;
};

/**
 * What the Day screen needs from the diary: one day's entries, correcting and deleting them, and copying. The real DiaryApi has all of it;
 * the sketch build's example data (src/mock/sketch-sources.ts) gives only this part, so the Day is the same screen in both.
 */
export type DayApi = Pick<DiaryApi, 'day' | 'updateEntry' | 'setDeleted' | 'deleteBatch' | 'deleteDish' | 'restoreDish' | 'copyPreview' | 'copyEntries'>;

type Reply<T> = { data: T | null; error: { message?: string; code?: string; details?: string } | null; status?: number };
type Thenable<T> = PromiseLike<Reply<T>>;

type Filterable = {
  eq(column: string, value: string | boolean): Filterable;
  is(column: string, value: null): Filterable;
  order(column: string, options?: { ascending: boolean }): Filterable;
  retry(enabled: boolean): Filterable;
  select(columns?: string): Filterable;
  maybeSingle(): Thenable<unknown>;
  single(): Thenable<unknown>;
  then: Thenable<unknown>['then'];
};

/** The small part of the Supabase client used here; tests give a fake one. */
export type DiaryClient = {
  rpc(name: string, args?: Record<string, unknown>): Thenable<unknown>;
  from(table: string): {
    select(columns: string): Filterable;
    update(values: Record<string, unknown>): Filterable;
  };
};

export function classifyFailure(error: { message?: string; code?: string }, status?: number): DiaryErrorKind {
  if (status === 401 || status === 403) return 'auth';
  const code = error.code ?? '';
  if (code === 'PGRST301' || code === 'PGRST302' || code === 'PGRST303' || code === '42501' || code === 'PT401') return 'auth';
  if (/\bjwt\b/i.test(error.message ?? '')) return 'auth';
  if (status === 0 || /failed to fetch|network|load failed|fetch/i.test(error.message ?? '')) return 'offline';
  return 'failed';
}

function fromThrown(e: unknown): DiaryError {
  if (e instanceof DiaryError) return e;
  const offline = (typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError;
  return new DiaryError(offline ? 'offline' : 'failed');
}

function parseExisting(details: string | undefined): DiaryEntry | null {
  if (!details) return null;
  try {
    return toDiaryEntry(JSON.parse(details) as DiaryEntryRow);
  } catch {
    return null;
  }
}

function itemJson(item: LogItem) {
  const base = itemJsonBase(item);
  return item.dishId && item.dishName ? { ...base, dish_id: item.dishId, dish_name: item.dishName } : base;
}

function itemJsonBase(item: LogItem) {
  if ('recipeId' in item) {
    return { client_id: item.clientId, recipe_id: item.recipeId, ...(item.portionCount !== undefined ? { portion_count: item.portionCount } : { grams: item.grams }) };
  }
  if ('offFoodId' in item) {
    return {
      client_id: item.clientId, off_food_id: item.offFoodId, confidence: item.confidence ?? 'estimated', ...qty(item),
      ...(item.eatenFraction != null ? { eaten_fraction: item.eatenFraction } : {}),
    };
  }
  if ('foodId' in item) {
    return {
      client_id: item.clientId, food_id: item.foodId, confidence: item.confidence ?? 'estimated', ...qty(item),
      ...(item.aiGramsEstimate != null ? { ai_grams_estimate: item.aiGramsEstimate } : {}),
      ...(item.eatenFraction != null ? { eaten_fraction: item.eatenFraction } : {}),
    };
  }
  const ai = {
    ...(item.aiGramsEstimate != null ? { ai_grams_estimate: item.aiGramsEstimate } : {}),
    ...(item.eatenFraction != null ? { eaten_fraction: item.eatenFraction } : {}),
  };
  if (item.referenceFoodId === null) {
    const g = item.guess;
    return {
      client_id: item.clientId, name: item.name, ...qty(item), ...ai,
      ...(g ? { kcal_per100: g.kcal, protein_g_per100: g.protein_g, fat_g_per100: g.fat_g, carbs_g_per100: g.carbs_g } : {}),
    };
  }
  const base = { client_id: item.clientId, reference_food_id: item.referenceFoodId, confidence: item.confidence ?? 'verified', ...ai };
  if (item.amount.kind === 'ml') return { ...base, ml: item.amount.ml }; // the server refuses it for a reference product (unit_mismatch)
  return item.amount.kind === 'grams'
    ? { ...base, grams: item.amount.grams }
    : { ...base, portion_id: item.amount.portion.id, portion_count: item.amount.count };
}

export function createDiaryApi(client: DiaryClient): DiaryApi {
  async function call<T>(run: () => Thenable<unknown>, pick: (data: unknown) => T): Promise<T> {
    try {
      const { data, error, status } = await run();
      if (error) {
        if (error.code === 'PT409' || /client_id_conflict/.test(error.message ?? '')) throw new DiaryError('conflict', parseExisting(error.details));
        // The database refused an amount in the wrong unit (g for a drink, ml for food) or a change of an entry's unit.
        if (/source_not_found/.test(error.message ?? '')) throw new DiaryError('failed', null, 'source_not_found');
        if (/unit_cannot_change/.test(error.message ?? '')) throw new DiaryError('failed', null, 'unit_cannot_change');
        for (const reason of ['portion_count_out_of_range', 'grams_out_of_range', 'amount_too_large', 'recipe_empty', 'recipe_values_impossible', 'recipe_not_found'] as const) {
          if ((error.message ?? '').includes(reason)) throw new DiaryError('failed', null, reason);
        }
        if (/unit_mismatch|ml_required|grams_and_ml_together/.test(error.message ?? '')) throw new DiaryError('failed', null, 'unit_mismatch');
        throw new DiaryError(classifyFailure(error, status));
      }
      return pick(data);
    } catch (e) {
      throw fromThrown(e);
    }
  }
  const rows = (data: unknown) => (Array.isArray(data) ? data : []);
  // A change only ever writes the amount column of the entry's own unit (never the basis; the database refuses that).
  const amountColumns = (amount: Amount) =>
    amount.kind === 'ml'
      ? { ml: amount.ml }
      : amount.kind === 'grams'
      ? { grams: amount.grams, portion_label: null, portion_count: null }
      : { grams: Math.round(amount.portion.grams * amount.count * 10) / 10, portion_label: amount.portion.label, portion_count: amount.count };

  return {
    logMeal(request) {
      return call(
        () =>
          client.rpc('log_meal', {
            p_batch_id: request.batchId,
            p_local_date: request.localDate,
            p_meal: request.meal,
            p_method: request.method ?? 'manual',
            p_items: request.items.map(itemJson),
            ...(request.aiModel ? { p_ai_model: request.aiModel } : {}),
          }),
        (data) => rows(data).map((r) => toDiaryEntry(r as DiaryEntryRow)),
      );
    },
    async day(localDate) {
      const [list, totals] = await Promise.all([
        call(
          () => client.from('log_entries').select(DIARY_ENTRY_COLUMNS).eq('local_date', localDate).is('deleted_at', null).order('created_at', { ascending: true }).retry(false),
          (data) => rows(data).map((r) => toDiaryEntry(r as DiaryEntryRow)),
        ),
        call(
          () => client.rpc('day_totals', { p_date: localDate }),
          (data) => toDayTotals(rows(data)[0] as DayTotalsRow | undefined),
        ),
      ]);
      return { entries: list, totals };
    },
    entry(id) {
      return call(
        () => client.from('log_entries').select(DIARY_ENTRY_COLUMNS).eq('id', id).retry(false).maybeSingle(),
        (data) => (data ? toDiaryEntry(data as DiaryEntryRow) : null),
      );
    },
    updateEntry(id, change) {
      const values: Record<string, unknown> = {};
      if (change.amount) Object.assign(values, amountColumns(change.amount));
      if (change.meal) values.meal = change.meal;
      return call(
        () => client.from('log_entries').update(values).eq('id', id).select(DIARY_ENTRY_COLUMNS).single(),
        (data) => toDiaryEntry(data as DiaryEntryRow),
      );
    },
    setDeleted(id, deleted) {
      return call(
        () => client.from('log_entries').update({ deleted_at: deleted ? new Date().toISOString() : null }).eq('id', id).select(DIARY_ENTRY_COLUMNS).single(),
        (data) => toDiaryEntry(data as DiaryEntryRow),
      );
    },
    deleteBatch(batchId) {
      return call(
        () => client.from('log_entries').update({ deleted_at: new Date().toISOString() }).eq('batch_id', batchId).is('deleted_at', null).select('id'),
        (data) => rows(data).length,
      );
    },
    async deleteDish(dish) {
      const deletedAt = new Date().toISOString();
      const count = await call(
        () => client.from('log_entries').update({ deleted_at: deletedAt }).eq('dish_id', dish.dishId).eq('local_date', dish.localDate).eq('meal', dish.meal).is('deleted_at', null).select('id'),
        (data) => rows(data).length,
      );
      return { count, deletedAt };
    },
    restoreDish(dish, deletedAt) {
      return call(
        () => client.from('log_entries').update({ deleted_at: null }).eq('dish_id', dish.dishId).eq('local_date', dish.localDate).eq('meal', dish.meal).eq('deleted_at', deletedAt).select('id'),
        (data) => rows(data).length,
      );
    },
    copyPreview(sourceIds) {
      return call(
        () => client.rpc('copy_preview', { p_source_ids: sourceIds }),
        (data) => rows(data).map((r) => ({ sourceId: (r as { source_id: string }).source_id, canCopy: (r as { can_copy: boolean }).can_copy === true, linkCut: (r as { link_cut: boolean }).link_cut === true })),
      );
    },
    copyEntries(request) {
      return call(
        () => client.rpc('copy_entries', { p_batch_id: request.batchId, p_source_ids: request.sourceIds, p_local_date: request.localDate, p_meal: request.meal }),
        (data) => rows(data).map((r) => toDiaryEntry(r as DiaryEntryRow)),
      );
    },
    recent(limit = 20) {
      return call(
        () => client.rpc('recent_foods', { p_limit: limit }),
        (data) => rows(data).map((r) => toRecentFood(r as RecentFoodRow)).filter((f) => f.kind === 'reference' || f.kind === 'own' || f.kind === 'off' || f.kind === 'recipe'),
      );
    },
    frequent(limit = 20) {
      return call(
        () => client.rpc('frequent_foods', { p_days: 60, p_limit: limit }),
        (data) => rows(data).map((r) => toRecentFood(r as RecentFoodRow)).filter((f) => f.kind === 'reference' || f.kind === 'own' || f.kind === 'off' || f.kind === 'recipe'),
      );
    },
    portions(referenceFoodId) {
      return call(
        () => client.from('portions').select('id,label,grams').eq('reference_food_id', referenceFoodId).is('user_id', null).is('deleted_at', null).order('grams', { ascending: true }).retry(false),
        (data) => rows(data).map((r) => toPortion(r as PortionRow)),
      );
    },
  };
}
