/** @jest-environment node */
// The preparation method (reference_foods.prep) that migration 20270108090100_reference_data_prep.sql gives to the 76
// foods must say the same as the old hand-written states in supabase/functions/photo-log/food-states.ts, so nothing drifts.
import { readFileSync } from 'node:fs';
import { FOOD_STATES, type FoodState } from '../../supabase/functions/photo-log/food-states.ts';

const SCHEMA = readFileSync(new URL('../../supabase/migrations/20270108090000_reference_foods_expand.sql', import.meta.url), 'utf8');
const BACKFILL = readFileSync(new URL('../../supabase/migrations/20270108090100_reference_data_prep.sql', import.meta.url), 'utf8');
const CSV = readFileSync(new URL('../../data/usda/foods.csv', import.meta.url), 'utf8').trim().split('\n');

// which old state each prep value stands for
const STATE_OF_PREP: Record<string, FoodState> = {
  raw: 'raw', dry: 'raw',
  boiled: 'cooked', stewed: 'cooked', baked: 'cooked', grilled: 'cooked', pan_fried: 'cooked', deep_fried: 'cooked', breaded_fried: 'cooked',
  asis: 'asis',
  unknown: 'unknown', processed: 'unknown', cured: 'unknown',
};

const rows = [...BACKFILL.matchAll(/^\s*\('(\d+)', '(\w+)', '(\w+)'\)/gm)].map((m) => ({ id: m[1], prep: m[2], dataType: m[3] }));

describe('reference_foods.prep backfill of the 76 foods', () => {
  it('covers exactly the 76 foods of data/usda/foods.csv, once each', () => {
    const csvIds = CSV.slice(1).map((l) => l.split(';')[0]).sort();
    expect(csvIds).toHaveLength(76);
    expect(rows.map((r) => r.id).sort()).toEqual(csvIds);
  });

  it('every food of the old food-states.ts has the matching prep, and nothing else is listed', () => {
    expect(Object.keys(FOOD_STATES).sort()).toEqual(rows.map((r) => r.id).sort());
    for (const r of rows) {
      expect(STATE_OF_PREP[r.prep]).toBeDefined();
      expect({ id: r.id, state: STATE_OF_PREP[r.prep] }).toEqual({ id: r.id, state: FOOD_STATES[r.id] });
    }
  });

  it('only uses values the table check allows', () => {
    const allowed = [...(/prep in \(([^)]*)\)/.exec(SCHEMA)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]).sort();
    expect(allowed).toEqual(Object.keys(STATE_OF_PREP).sort());
    for (const r of rows) expect(allowed).toContain(r.prep);
  });

  it('separates boiled from baked and pan-fried by the USDA description', () => {
    const desc = new Map(CSV.slice(1).map((l) => { const c = l.split(';'); return [c[0], c[4].toLowerCase()]; }));
    for (const r of rows.filter((x) => STATE_OF_PREP[x.prep] === 'cooked')) {
      const d = desc.get(r.id) ?? '';
      if (/cooked, roasted|cooked, dry heat/.test(d)) expect(r.prep).toBe('baked');
      else if (/pan-broiled|pan-browned/.test(d)) expect(r.prep).toBe('pan_fried');
      else expect(r.prep).toBe('boiled');
    }
    for (const r of rows.filter((x) => x.prep === 'dry')) expect(desc.get(r.id)).toMatch(/dry|raw/);
  });

  it('data_type follows the USDA dataset of the CSV', () => {
    const source = new Map(CSV.slice(1).map((l) => { const c = l.split(';'); return [c[0], c[2]]; }));
    for (const r of rows) expect(r.dataType).toBe(source.get(r.id) === 'Foundation' ? 'foundation' : 'sr_legacy');
  });
});
