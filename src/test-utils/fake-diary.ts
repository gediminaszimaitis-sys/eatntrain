import { DiaryError, type CopyRequest, type DiaryApi, type LogRequest } from '@/data/diary';
import { amountGrams, toDayTotals, type DiaryEntry, type Meal, type Portion, type RecentFood } from '@/domain/diary';

export const EGG_ID = '11111111-1111-4111-8111-111111111111';
export const EGG_PORTIONS: Portion[] = [
  { id: 'p-s', label: 'kiaušinis, S dydis', grams: 44 },
  { id: 'p-m', label: 'kiaušinis, M dydis', grams: 50 },
];

export const entry = (over: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id: 'e1', clientId: 'c1', batchId: null, localDate: '2026-12-16', meal: 'pusryciai', name: 'Kiaušinis (visas), žalias', referenceFoodId: EGG_ID, foodId: null,
  confidence: 'verified', note: null, basis: 'g', grams: 100, ml: null, portionLabel: null, portionCount: null, kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7,
  fiber: null, sugar: 0.4, satFat: 3.1, salt: 0.3, deleted: false, ...over,
});

/** An in-memory diary that behaves like log_meal: the same client id gives the same row, a different content is a conflict. */
export function fakeDiary(seed: DiaryEntry[] = [], extra: { recent?: RecentFood[]; frequent?: RecentFood[]; portions?: Portion[]; cutLinks?: string[] } = {}) {
  const rows = [...seed];
  let n = 100;
  let stamp = 0;
  const dishDeletedAt = new Map<string, string>();
  const api: jest.Mocked<DiaryApi> = {
    logMeal: jest.fn(async (r: LogRequest) => {
      const out: DiaryEntry[] = [];
      for (const item of r.items) {
        const off = 'offFoodId' in item;
        const own = 'foodId' in item || off;
        const named = !own && (item as { referenceFoodId: string | null }).referenceFoodId === null;
        const amt = 'amount' in item ? item.amount : null;
        const conf = 'confidence' in item ? item.confidence : undefined;
        const mlAmount = amt ? (amt.kind === 'ml' ? amt.ml : null) : ((item as { ml?: number }).ml ?? null);
        const grams = mlAmount !== null ? null : amt ? amountGrams(amt) : (item as { grams: number }).grams;
        const qtyKey = mlAmount !== null ? mlAmount : grams;
        const old = rows.find((e) => e.clientId === item.clientId);
        if (old) {
          const same = old.localDate === r.localDate && old.meal === r.meal && (old.basis === 'ml' ? old.ml : old.grams) === qtyKey && (off ? old.note === (item as { offFoodId: string }).offFoodId : 'foodId' in item ? old.foodId === item.foodId : old.referenceFoodId === (item as { referenceFoodId: string | null }).referenceFoodId);
          if (!same) throw new DiaryError('conflict', old);
          out.push(old);
          continue;
        }
        const e = entry({
          id: `e${++n}`, clientId: item.clientId, batchId: r.batchId, localDate: r.localDate, meal: r.meal as Meal, grams, ml: mlAmount, basis: mlAmount !== null ? 'ml' : 'g',
          ...(named ? { name: (item as { name: string }).name } : {}), referenceFoodId: own || named ? null : (item as { referenceFoodId: string }).referenceFoodId, foodId: 'foodId' in item ? item.foodId : null,
          ...(off ? { note: (item as { offFoodId: string }).offFoodId } : {}),
          confidence: named ? 'unclear' : (conf ?? 'verified'),
          portionLabel: amt?.kind === 'portion' ? amt.portion.label : null, portionCount: amt?.kind === 'portion' ? amt.count : null,
          kcal: Math.round((qtyKey ?? 0) * 1.43 * 10) / 10,
          dishId: (item as { dishId?: string }).dishId ?? null, dishName: (item as { dishName?: string }).dishName ?? null,
        });
        rows.push(e);
        out.push(e);
      }
      return out;
    }),
    day: jest.fn(async (d: string) => {
      const entries = rows.filter((e) => e.localDate === d && !e.deleted);
      const sum = (pick: (e: DiaryEntry) => number | null) => {
        const known = entries.filter((e) => pick(e) !== null);
        return { value: known.length === 0 ? null : known.reduce((a, e) => a + (pick(e) ?? 0), 0), known: known.length };
      };
      const k = sum((e) => e.kcal); const p = sum((e) => e.protein); const f = sum((e) => e.fat); const c = sum((e) => e.carbs);
      const fi = sum((e) => e.fiber); const su = sum((e) => e.sugar); const sa = sum((e) => e.satFat); const sl = sum((e) => e.salt);
      return {
        entries,
        totals: toDayTotals({
          entries: entries.length, kcal: k.value, kcal_known: k.known, protein_g: p.value, protein_g_known: p.known, fat_g: f.value, fat_g_known: f.known,
          carbs_g: c.value, carbs_g_known: c.known, fiber_g: fi.value, fiber_g_known: fi.known, sugar_g: su.value, sugar_g_known: su.known,
          sat_fat_g: sa.value, sat_fat_g_known: sa.known, salt_g: sl.value, salt_g_known: sl.known,
        }),
      };
    }),
    entry: jest.fn(async (id: string) => rows.find((e) => e.id === id) ?? null),
    updateEntry: jest.fn(async (id, change) => {
      const e = rows.find((x) => x.id === id)!;
      if (change.amount?.kind === 'ml') {
        if (e.basis !== 'ml') throw new DiaryError('failed'); // unit_mismatch: the database refuses it
        e.ml = change.amount.ml;
        e.kcal = Math.round(e.ml * 1.43 * 10) / 10;
      } else if (change.amount) {
        if (e.basis === 'ml') throw new DiaryError('failed');
        e.grams = amountGrams(change.amount);
        e.portionLabel = change.amount.kind === 'portion' ? change.amount.portion.label : null;
        e.portionCount = change.amount.kind === 'portion' ? change.amount.count : null;
        e.kcal = Math.round((e.grams ?? 0) * 1.43 * 10) / 10;
      }
      if (change.meal) e.meal = change.meal;
      return { ...e };
    }),
    setDeleted: jest.fn(async (id, deleted) => {
      const e = rows.find((x) => x.id === id)!;
      e.deleted = deleted;
      return { ...e };
    }),
    deleteBatch: jest.fn(async (batchId: string) => {
      const mine = rows.filter((e) => e.batchId === batchId && !e.deleted);
      mine.forEach((e) => { e.deleted = true; });
      return mine.length;
    }),
    deleteDish: jest.fn(async (d) => {
      const mine = rows.filter((e) => e.dishId === d.dishId && e.localDate === d.localDate && e.meal === d.meal && !e.deleted);
      const at = `at-${++stamp}`;
      mine.forEach((e) => { e.deleted = true; dishDeletedAt.set(e.id, at); });
      return { count: mine.length, deletedAt: at };
    }),
    // brings back only the parts deleted at that very moment (a part deleted earlier by itself stays deleted)
    restoreDish: jest.fn(async (d, at) => {
      const mine = rows.filter((e) => e.dishId === d.dishId && e.localDate === d.localDate && e.meal === d.meal && e.deleted && dishDeletedAt.get(e.id) === at);
      mine.forEach((e) => { e.deleted = false; });
      return mine.length;
    }),
    copyPreview: jest.fn(async (ids: string[]) =>
      ids.map((id) => ({ sourceId: id, canCopy: rows.some((e) => e.id === id && !e.deleted), linkCut: (extra.cutLinks ?? []).includes(id) })),
    ),
    // like copy_entries: all or none, the same batch again gives the same copies (their client id comes from batch + source)
    copyEntries: jest.fn(async (r: CopyRequest) => {
      const cid = (src: string) => `${r.batchId}:${src}`;
      const existing = r.sourceIds.map((id) => rows.find((e) => e.clientId === cid(id)));
      if (existing.every(Boolean)) return existing as DiaryEntry[];
      const sources = r.sourceIds.map((id) => rows.find((e) => e.id === id && !e.deleted));
      if (sources.some((e) => !e)) throw new DiaryError('failed', null, 'source_not_found');
      const copies = (sources as DiaryEntry[]).map((src) => ({
        ...src, id: `e${++n}`, clientId: cid(src.id), batchId: r.batchId, localDate: r.localDate, meal: r.meal ?? src.meal, deleted: false,
      }));
      rows.push(...copies);
      return copies;
    }),
    recent: jest.fn(async () => extra.recent ?? []),
    frequent: jest.fn(async () => extra.frequent ?? []),
    portions: jest.fn(async (_id: string) => extra.portions ?? EGG_PORTIONS),
  };
  return { api, rows };
}

export const recentFood = (over: Partial<RecentFood> = {}): RecentFood => ({
  kind: 'reference', productId: EGG_ID, name: 'Kiaušinis (visas), žalias', lastGrams: 100, lastMl: null, lastBasis: 'g', productBasis: 'g', lastPortionLabel: null, lastPortionCount: null, timesLogged: 3, ...over,
});
