// TIK ESKIZAMS: bendra atmintis iki puslapio perkrovimo. Duomenų bazės čia nėra (ji bus 1.x užduotyse).
import { useSyncExternalStore } from 'react';

import { addDays, localDate } from '@/domain/dates';
import type { MealId } from '@/domain/meals';
import type { Measurement, MeasurementKind } from '@/domain/measurements';
import { newEntryId, todayEntries, yesterdayEntries, TARGETS, type MockEntry } from './day';
import type { EntryStatus } from '@/domain/types';

export type Notice = { text: string; onUndo?: () => void; actionLabel?: string; warning?: boolean };

type State = {
  today: string;
  entries: Record<string, MockEntry[]>;
  /** Water and weight records of the sketch (the same shape the real measurements have). `deleted` ids are hidden, so "Atšaukti" can bring them back. */
  measurements: Measurement[];
  deletedMeasurements: string[];
  notice: Notice | null;
  /** Bumped each time the Įrašyti tab is pressed, so a manual meal choice is forgotten. */
  logVisit: number;
};

let measurementCounter = 0;
const record = (kind: MeasurementKind, amount: number, localDate: string, time: string): Measurement => {
  const id = `m${++measurementCounter}`;
  return { id, kind, amount, localDate, measuredAt: `${localDate}${time}`, clientId: id, source: 'manual' };
};

function seed(today: string): State {
  return {
    today,
    entries: { [today]: todayEntries(), [addDays(today, -1)]: yesterdayEntries() },
    measurements: [
      record('water', 750, today, 'T07:40:00Z'),
      record('water', 1500, addDays(today, -1), 'T17:20:00Z'),
      record('weight', 84900, addDays(today, -10), 'T06:30:00Z'),
      record('weight', 84300, addDays(today, -3), 'T06:30:00Z'),
    ],
    deletedMeasurements: [],
    notice: null,
    logVisit: 0,
  };
}

let state: State = seed(localDate(new Date()));
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (next: State) => {
  state = next;
  emit();
};

export const store = {
  getState: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  /** Back to the starting data (tests, or after a page reload this happens by itself). */
  reset(today: string = localDate(new Date())) {
    set(seed(today));
  },

  /** Re-reads "today" (e.g. when the app is opened again after midnight). Entries are kept. */
  refreshToday(now: Date = new Date()) {
    const today = localDate(now);
    if (today !== state.today) set({ ...state, today });
  },
  /** The Įrašyti tab was pressed: start again from today and the meal for the time of day. */
  startNewLogVisit() {
    set({ ...state, logVisit: state.logVisit + 1 });
  },

  entriesOn: (date: string): MockEntry[] => state.entries[date] ?? [],
  findEntry: (date: string, id: string): MockEntry | undefined => (state.entries[date] ?? []).find((e) => e.id === id),

  addEntry(date: string, e: { meal: MealId; foodId: string; grams: number; status: EntryStatus }): MockEntry {
    const entry: MockEntry = { id: newEntryId(), ...e };
    set({ ...state, entries: { ...state.entries, [date]: [...store.entriesOn(date), entry] } });
    return entry;
  },
  addCopies(date: string, entries: MockEntry[]): MockEntry[] {
    const copies = entries.map((e) => ({ ...e, id: newEntryId() }));
    set({ ...state, entries: { ...state.entries, [date]: [...store.entriesOn(date), ...copies] } });
    return copies;
  },
  /** Removes an entry and returns an undo function that puts it back where it was. */
  removeEntry(date: string, id: string): (() => void) | null {
    const list = store.entriesOn(date);
    const index = list.findIndex((e) => e.id === id);
    if (index < 0) return null;
    const removed = list[index];
    set({ ...state, entries: { ...state.entries, [date]: list.filter((e) => e.id !== id) } });
    return () => {
      const now = store.entriesOn(date);
      const copy = [...now];
      copy.splice(Math.min(index, copy.length), 0, removed);
      set({ ...state, entries: { ...state.entries, [date]: copy } });
    };
  },
  removeMany(date: string, ids: string[]) {
    set({ ...state, entries: { ...state.entries, [date]: store.entriesOn(date).filter((e) => !ids.includes(e.id)) } });
  },
  updateEntry(date: string, id: string, patch: Partial<Pick<MockEntry, 'grams' | 'meal'>>) {
    set({
      ...state,
      entries: { ...state.entries, [date]: store.entriesOn(date).map((e) => (e.id === id ? { ...e, ...patch } : e)) },
    });
  },

  /** The records of one kind on the days `from`..`to` that are not deleted. */
  measurementsOf: (kind: MeasurementKind, from: string, to: string): Measurement[] =>
    state.measurements.filter((m) => m.kind === kind && m.localDate >= from && m.localDate <= to && !state.deletedMeasurements.includes(m.id)),
  /** Adds a record; the same client id again returns the record that is already there. */
  addMeasurement(input: { clientId: string; kind: MeasurementKind; amount: number; localDate: string }): Measurement {
    const old = state.measurements.find((m) => m.clientId === input.clientId);
    if (old) return old;
    const m = { ...record(input.kind, input.amount, input.localDate, ''), measuredAt: new Date().toISOString(), clientId: input.clientId };
    set({ ...state, measurements: [...state.measurements, m] });
    return m;
  },
  /** Hides (true) or brings back (false) a record; false when there is no such record. */
  setMeasurementDeleted(id: string, deleted: boolean): boolean {
    if (!state.measurements.some((m) => m.id === id)) return false;
    const rest = state.deletedMeasurements.filter((d) => d !== id);
    set({ ...state, deletedMeasurements: deleted ? [...rest, id] : rest });
    return true;
  },

  showNotice(notice: Notice) {
    set({ ...state, notice });
  },
  clearNotice() {
    if (state.notice) set({ ...state, notice: null });
  },
};

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(state), () => select(state));
}

export { TARGETS };
