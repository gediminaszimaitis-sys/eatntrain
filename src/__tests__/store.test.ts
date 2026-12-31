import { store } from '@/mock/store';

import { TODAY, YESTERDAY } from '@/test-utils/helpers';

beforeEach(() => store.reset(TODAY));

const bananaOnly = () => store.entriesOn(TODAY).filter((e) => e.foodId === 'bananas');

describe('sketch store (shared memory until reload)', () => {
  it('starts with fictional entries for today and yesterday', () => {
    expect(store.entriesOn(TODAY).length).toBeGreaterThan(0);
    expect(store.entriesOn(YESTERDAY).length).toBeGreaterThan(0);
    expect(store.entriesOn('2026-01-01')).toEqual([]);
  });

  it('adds an entry to the chosen day only', () => {
    const before = store.entriesOn(TODAY).length;
    const e = store.addEntry(YESTERDAY, { meal: 'pietus', foodId: 'obuolys', grams: 100, status: 'verified' });
    expect(store.entriesOn(TODAY)).toHaveLength(before);
    expect(store.findEntry(YESTERDAY, e.id)).toMatchObject({ foodId: 'obuolys', grams: 100 });
  });

  it('removes an entry and the undo puts it back in the same place', () => {
    const order = store.entriesOn(TODAY).map((e) => e.id);
    const middle = order[2];
    const undo = store.removeEntry(TODAY, middle)!;
    expect(store.entriesOn(TODAY).map((e) => e.id)).toEqual(order.filter((id) => id !== middle));
    undo();
    expect(store.entriesOn(TODAY).map((e) => e.id)).toEqual(order);
  });

  it('returns null when removing an unknown entry', () => {
    expect(store.removeEntry(TODAY, 'nera')).toBeNull();
  });

  it('updates grams and meal', () => {
    const banana = bananaOnly()[0];
    store.updateEntry(TODAY, banana.id, { grams: 200, meal: 'vakariene' });
    expect(store.findEntry(TODAY, banana.id)).toMatchObject({ grams: 200, meal: 'vakariene' });
  });

  it('copies entries with new ids', () => {
    const src = store.entriesOn(YESTERDAY).filter((e) => e.meal === 'vakariene');
    const copies = store.addCopies(TODAY, src);
    expect(copies).toHaveLength(src.length);
    expect(copies.map((c) => c.id)).not.toEqual(src.map((s) => s.id));
    expect(store.entriesOn(TODAY).filter((e) => e.meal === 'vakariene')).toHaveLength(src.length);
  });

  it('keeps water and weight records: a new one shows, the same client id again changes nothing, deleting hides and bringing back shows', () => {
    const from = '2026-12-01';
    const before = store.measurementsOf('water', from, TODAY).length;
    const m = store.addMeasurement({ clientId: 'c1', kind: 'water', amount: 250, localDate: TODAY });
    expect(store.addMeasurement({ clientId: 'c1', kind: 'water', amount: 250, localDate: TODAY })).toBe(m);
    expect(store.measurementsOf('water', from, TODAY)).toHaveLength(before + 1);
    expect(store.measurementsOf('weight', TODAY, TODAY)).toHaveLength(0);
    expect(store.setMeasurementDeleted(m.id, true)).toBe(true);
    expect(store.measurementsOf('water', from, TODAY)).toHaveLength(before);
    store.setMeasurementDeleted(m.id, false);
    expect(store.measurementsOf('water', from, TODAY)).toHaveLength(before + 1);
    expect(store.setMeasurementDeleted('nera', true)).toBe(false);
  });

  it('reset brings back the starting data', () => {
    store.removeMany(TODAY, store.entriesOn(TODAY).map((e) => e.id));
    store.reset(TODAY);
    expect(store.entriesOn(TODAY).length).toBeGreaterThan(0);
  });
});

describe('"today" after midnight', () => {
  afterEach(() => jest.useRealTimers());

  it('moves to the new day when asked again with a changed clock, and keeps the entries', () => {
    const count = store.entriesOn(TODAY).length;
    jest.useFakeTimers({ now: new Date('2026-12-16T21:30:00Z') }); // 23:30 in Vilnius, still the 16th
    store.refreshToday();
    expect(store.getState().today).toBe(TODAY);
    jest.setSystemTime(new Date('2026-12-16T22:30:00Z')); // 00:30 in Vilnius, the 17th
    store.refreshToday();
    expect(store.getState().today).toBe('2026-12-17');
    expect(store.entriesOn(TODAY)).toHaveLength(count);
  });

  it('a new Įrašyti visit is counted', () => {
    const before = store.getState().logVisit;
    store.startNewLogVisit();
    expect(store.getState().logVisit).toBe(before + 1);
  });
});
