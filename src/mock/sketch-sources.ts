// TIK ESKIZAMS: the example data of the sketch build, given to the ONE Day screen through the same interfaces the real data has
// (DayApi, TargetsApi, MeasurementsApi). The Day itself does not know whether it is fed by the database or by this memory.
import { DiaryError, type DayApi } from '@/data/diary';
import { MeasurementsError, type MeasurementsApi } from '@/data/measurements';
import { TargetsError, type TargetsApi } from '@/data/targets';
import { addDays } from '@/domain/dates';
import { amountGrams, type DayTotals, type DiaryEntry, type Meal, type Sum } from '@/domain/diary';
import type { Target } from '@/domain/targets';
import { sumKnown, type Nullable } from '@/domain/nutrition';
import type { Per100 } from '@/domain/types';
import { dayTotals, entryValue, TARGETS, type MockEntry } from './day';
import { getFood } from './foods';
import { store } from './store';

/** Where an entry is: the memory keeps entries per day, the Day only knows ids. */
function locate(id: string): { date: string; entry: MockEntry } | null {
  for (const [date, list] of Object.entries(store.getState().entries)) {
    const entry = list.find((e) => e.id === id);
    if (entry) return { date, entry };
  }
  return null;
}

/** Copies made by "Kaip vakar" and co.: the batch id lets "Atšaukti" remove exactly those. */
const batches = new Map<string, { date: string; ids: string[] }>();
/** Entries deleted from the Day: how to put each back where it was. */
const undoers = new Map<string, () => void>();

function asDiaryEntry(date: string, e: MockEntry): DiaryEntry {
  const food = getFood(e.foodId)!;
  const v = (key: keyof Per100): number | null => entryValue(e, key);
  const batch = [...batches.entries()].find(([, b]) => b.ids.includes(e.id));
  return {
    id: e.id,
    clientId: e.id,
    batchId: batch ? batch[0] : null,
    localDate: date,
    meal: e.meal,
    name: food.name,
    referenceFoodId: food.id,
    foodId: null,
    confidence: e.status,
    note: null,
    basis: 'g',
    grams: e.grams,
    ml: null,
    portionLabel: null,
    portionCount: null,
    kcal: v('kcal'),
    protein: v('protein'),
    fat: v('fat'),
    carbs: v('carbs'),
    fiber: v('fiber'),
    sugar: v('sugar'),
    satFat: v('satFat'),
    salt: v('salt'),
    deleted: false,
  };
}

const sum = (list: readonly MockEntry[], key: keyof Per100): Sum => sumKnown(list.map((e): Nullable => entryValue(e, key)));

function totalsOf(list: readonly MockEntry[]): DayTotals {
  return {
    entries: list.length,
    kcal: sum(list, 'kcal'),
    protein: sum(list, 'protein'),
    fat: sum(list, 'fat'),
    carbs: sum(list, 'carbs'),
    fiber: sum(list, 'fiber'),
    sugar: sum(list, 'sugar'),
    satFat: sum(list, 'satFat'),
    salt: sum(list, 'salt'),
  };
}

const gone = () => new DiaryError('failed');

/**
 * The sketch memory (src/mock/store.ts) as the Day's diary. `empty` is the forced "empty day" of the sketch switches.
 * Writes go to the same memory the sketch's Įrašyti and product screens write to, so what is logged there shows on the Day.
 */
export function createSketchDiary(options: { empty?: boolean } = {}): DayApi {
  return {
    async day(localDate) {
      const list = options.empty ? [] : store.entriesOn(localDate);
      return { entries: list.map((e) => asDiaryEntry(localDate, e)), totals: totalsOf(list) };
    },
    async updateEntry(id, change) {
      const at = locate(id);
      if (!at) throw gone();
      const patch: { grams?: number; meal?: Meal } = {};
      if (change.amount && change.amount.kind !== 'ml') patch.grams = amountGrams(change.amount);
      if (change.meal) patch.meal = change.meal;
      store.updateEntry(at.date, id, patch);
      return asDiaryEntry(at.date, locate(id)!.entry);
    },
    async setDeleted(id, deleted) {
      if (deleted) {
        const at = locate(id);
        const undo = at ? store.removeEntry(at.date, id) : null;
        if (!at || !undo) throw gone();
        undoers.set(id, undo);
        return { ...asDiaryEntry(at.date, at.entry), deleted: true };
      }
      const undo = undoers.get(id);
      if (!undo) throw gone();
      undo();
      undoers.delete(id);
      return asDiaryEntry(locate(id)!.date, locate(id)!.entry);
    },
    async deleteBatch(batchId) {
      const batch = batches.get(batchId);
      if (!batch) return 0;
      const here = batch.ids.filter((id) => store.findEntry(batch.date, id));
      store.removeMany(batch.date, here);
      return here.length;
    },
    // the sketch has no prepared dishes, so these are never reached
    async deleteDish() {
      return { count: 0, deletedAt: new Date().toISOString() };
    },
    async restoreDish() {
      return 0;
    },
    async copyPreview(sourceIds) {
      return sourceIds.map((sourceId) => ({ sourceId, canCopy: locate(sourceId) !== null, linkCut: false }));
    },
    async copyEntries({ batchId, sourceIds, localDate, meal }) {
      const old = batches.get(batchId);
      if (old) return old.ids.map((id) => asDiaryEntry(old.date, store.findEntry(old.date, id)!));
      const sources = sourceIds.map((id) => locate(id)?.entry);
      if (sources.some((s) => !s)) throw new DiaryError('failed', null, 'source_not_found');
      const copies = store.addCopies(localDate, (sources as MockEntry[]).map((s) => (meal ? { ...s, meal } : s)));
      batches.set(batchId, { date: localDate, ids: copies.map((c) => c.id) });
      return copies.map((c) => asDiaryEntry(localDate, c));
    },
  };
}

/**
 * The example target. In the sketch scenario "over" it sits just below what was eaten that day, so the over wording can be reviewed.
 */
export function createSketchTargets(scenario?: 'over'): TargetsApi {
  return {
    async forDay(day): Promise<Target> {
      const over = scenario === 'over';
      const eaten = dayTotals(store.entriesOn(day));
      return {
        id: 'sketch-target',
        validFrom: addDays(day, -30),
        kcal: over ? Math.round(eaten.kcal) - 120 : TARGETS.kcal,
        proteinG: over ? 60 : TARGETS.protein,
        fatG: TARGETS.fat,
        carbsG: TARGETS.carbs,
        waterMl: TARGETS.waterMl,
      };
    },
    // the sketch never changes targets
    async save() {
      throw new TargetsError('failed');
    },
    async saveCalculated() {
      throw new TargetsError('failed');
    },
  };
}

/** The example water and weight records (the sketch memory keeps them, so a new record shows on the tiles and "Atšaukti" removes it). */
export function createSketchMeasurements(): MeasurementsApi {
  return {
    async list(kind, from, to) {
      return store.measurementsOf(kind, from, to);
    },
    async log(input) {
      return store.addMeasurement(input);
    },
    async setDeleted(id, deleted) {
      if (!store.setMeasurementDeleted(id, deleted)) throw new MeasurementsError('failed');
    },
  };
}
