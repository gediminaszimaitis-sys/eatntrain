// TIK ESKIZAMS: bendra atmintis iki puslapio perkrovimo. Duomenų bazės čia nėra (ji bus 1.x užduotyse).
import { useSyncExternalStore } from 'react';

import { addDays, localDate } from '@/domain/dates';
import type { MealId } from '@/domain/meals';
import { newEntryId, todayEntries, yesterdayEntries, TARGETS, type MockEntry } from './day';
import type { EntryStatus } from '@/domain/types';

export type Notice = { text: string; onUndo?: () => void; actionLabel?: string; warning?: boolean };

type State = {
  today: string;
  entries: Record<string, MockEntry[]>;
  water: Record<string, number>;
  notice: Notice | null;
  /** Bumped each time the Įrašyti tab is pressed, so a manual meal choice is forgotten. */
  logVisit: number;
};

function seed(today: string): State {
  return {
    today,
    entries: { [today]: todayEntries(), [addDays(today, -1)]: yesterdayEntries() },
    water: { [today]: 750, [addDays(today, -1)]: 1500 },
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

  waterOn: (date: string): number => state.water[date] ?? 0,
  addWater(date: string, ml: number) {
    set({ ...state, water: { ...state.water, [date]: Math.max(0, store.waterOn(date) + ml) } });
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
