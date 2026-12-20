/** @jest-environment node */
// 1.3b PR 3: drinks from Open Food Facts, read ONLY from the maker's / packaging's "as sold, per 100 ml" set. Real answers saved on 2026-12-20
// (src/__tests__/fixtures/off) and changed copies. Powders (cocoa, soup) are NOT drinks: only their "prepared" set is per 100 ml.
import { readFileSync } from 'fs';

import { offValues, setsDiffer } from '../domain/off-values';
import { readOffReply } from '../../supabase/functions/barcode-lookup/off-reply.ts';

const fx = (n: string): any => JSON.parse(readFileSync(`src/__tests__/fixtures/off/${n}.json`, 'utf8'));
const product = (n: string) => {
  const j = fx(n);
  const r = readOffReply(j, j.code);
  if (r.kind !== 'product') throw new Error(`not a product: ${JSON.stringify(r)}`);
  return r;
};
const ok = (n: string) => {
  const v = offValues(product(n).raw);
  if (v.status !== 'ok') throw new Error(`${n}: ${JSON.stringify(v)}`);
  return v;
};

describe('real drinks with a per 100 ml set', () => {
  it.each([
    ['redbull', 46, 11, 250], ['monster', 47, 11, 500], ['minutemaid', 45, 10.1, 330], ['lait', 60, 4.7, 1000], ['dvaro', 63, 4.7, 1000],
    ['apple-juice', 43, 10, 1000], ['almond', 15, 0, 1000],
  ] as const)('%s: %s kcal, %s g sugar per 100 ml, pack %s ml', (n, kcal, sugar, pack) => {
    const v = ok(n);
    expect(v.basis).toBe('ml');
    expect(v.values.kcal).toBe(kcal);
    expect(v.values.sugar).toBe(sugar);
    expect(product(n).packageMl).toBe(pack);
    expect(product(n).servingG).toBeNull();
  });
  it('Coca-Cola: the maker\'s per 100 ml set has no kcal, so kcal is worked out from its kJ and marked (never taken from the 100 g set)', () => {
    const r = product('cola');
    const set = fx('cola').product.nutrition.input_sets.find((s: any) => s.per === '100ml');
    expect(set.nutrients['energy-kcal']?.value).toBeUndefined();
    const v = ok('cola');
    expect(v.basis).toBe('ml');
    expect(v.values.kcal).toBe(Math.round((set.nutrients['energy-kj'].value / 4.184) * 10) / 10);
    expect(v.derived.kcalFromKj).toBe(true);
    expect(v.marks.kcal).toBe('from_kj');
    expect(r.packageMl).toBe(330);
    expect(r.servingMl).toBe(330);
  });
  it('Absolut vodka: ethanol from % by volume (0.789 g/ml) and the kcal check agrees (7 kcal per g)', () => {
    const v = ok('absolut');
    expect(v.values.kcal).toBe(221);
    expect(v.alcoholG).toBe(31.56);
    expect(v.marks.alcohol).toBe('from_abv');
    expect(Math.abs(v.alcoholG! * 7 - v.values.kcal!)).toBeLessThan(2);
    expect(product('absolut').packageMl).toBe(500);
  });
  it('a printed 0 % alcohol stays 0 (not unknown)', () => {
    expect(ok('monster').alcoholG).toBe(0);
  });
  it('a drink without a typed value in the per 100 ml set gets null, never a value from another set', () => {
    const j = fx('redbull');
    const set = j.product.nutrition.input_sets.find((s: any) => s.per === '100ml');
    delete set.nutrients.carbohydrates;
    const r = readOffReply(j, j.code);
    if (r.kind !== 'product') throw new Error('x');
    const v = offValues(r.raw);
    expect(v).toMatchObject({ status: 'ok', values: { carbs: null, kcal: 46 } });
  });
});

describe('drinks that are NOT read', () => {
  it('Corona: the per 100 ml set (35 kcal) and the per 100 g set (42 kcal) disagree: unclear, label', () => {
    const r = product('corona');
    expect(r.raw.basis).toBe('ml');
    expect(r.raw.otherSetKcal).toBe(42);
    expect(offValues(r.raw)).toEqual({ status: 'needs-label', why: 'liquid-sets-differ' });
  });
  it('Heineken (beer, only a per 100 g set): a drink by its % vol, but nothing to read: label', () => {
    const r = product('heineken');
    expect(r.raw.basis).toBe('liquid');
    expect(offValues(r.raw)).toEqual({ status: 'needs-label', why: 'liquid' });
  });
  it('a cola with only a serving of "330 g" and no ml set: label', () => {
    expect(product('cola-serving').raw.basis).toBe('liquid');
  });
  it('an estimate set per 100 ml is never used', () => {
    const j = fx('redbull');
    for (const s of j.product.nutrition.input_sets) if (s.per === '100ml') s.source = 'estimate';
    j.product.nutrition.aggregated_set.per = '100g';
    const r = readOffReply(j, j.code);
    if (r.kind !== 'product') throw new Error('x');
    expect(r.raw.basis).toBe('liquid');
  });
  it('a "prepared" per 100 ml set is never a drink set (only as sold counts)', () => {
    const j = fx('redbull');
    for (const s of j.product.nutrition.input_sets) if (s.per === '100ml') s.preparation = 'prepared';
    j.product.nutrition.aggregated_set.preparation = 'prepared';
    j.product.quantity = '250 g';
    j.product.serving_size = '10 g';
    const r = readOffReply(j, j.code);
    if (r.kind !== 'product') throw new Error('x');
    expect(r.liquid).toBeNull();
    expect(r.raw.basis).toBe('unknown');
  });
});

describe('powders are not drinks (a per 100 ml set that is only for the prepared drink)', () => {
  it.each([['nesquik', 'Nesquik cocoa powder: as sold per 100 g, prepared per 100 ml, the aggregated set even says per 100 ml'], ['knorr-soup', 'Knorr soup powder'], ['le-chocolat', 'cocoa powder with an as sold serving in ml']])(
    '%s (%s)', (n) => {
      const j = fx(n);
      expect(JSON.stringify(j.product.nutrition.input_sets)).toMatch(/"per":"100ml"|"per_unit":"ml"/);
      expect(j.product.nutrition.input_sets.some((s: any) => s.per === '100g' && s.preparation === 'as_sold' && s.source !== 'estimate')).toBe(true);
      const r = product(n);
      expect(r.liquid).toBeNull();
      expect(r.raw.basis).not.toBe('ml');
      expect(r.raw.basis).not.toBe('liquid');
      // never the numbers of the prepared drink
      const v = offValues(r.raw);
      expect(v.status === 'ok' ? v.basis : 'g').toBe('g');
    });
  it('the aggregated set of Nesquik says per 100 ml and prepared: still not a drink', () => {
    const j = fx('nesquik');
    expect(j.product.nutrition.aggregated_set.per).toBe('100ml');
    expect(j.product.nutrition.aggregated_set.preparation).toBe('prepared');
    expect(product('nesquik').liquid).toBeNull();
  });
});

describe('the two sets of a drink must agree: a relative AND an absolute limit', () => {
  it('a 1 and a 2 kcal drink (no sugar) are not "far apart"; 40 and 44 are not either; 35 and 42 are', () => {
    expect(setsDiffer(1, 2)).toBe(false);
    expect(setsDiffer(0, 3)).toBe(false);
    expect(setsDiffer(0, 3.1)).toBe(true);
    expect(setsDiffer(40, 44)).toBe(false);
    expect(setsDiffer(35, 42)).toBe(true);
    expect(setsDiffer(100, 110)).toBe(false);
    expect(setsDiffer(100, 115)).toBe(true);
    expect(setsDiffer(42, 42)).toBe(false);
  });
  it('a zero-calorie drink with a 1 kcal and a 2 kcal set is read', () => {
    const r = product('redbull');
    r.raw.kcal = 1;
    r.raw.otherSetKcal = 2;
    expect(offValues(r.raw).status).toBe('ok');
  });
  it('no kcal in either set: nothing to compare, the drink is read', () => {
    const r = product('redbull');
    r.raw.kcal = null;
    r.raw.kj = null;
    r.raw.otherSetKcal = 80;
    expect(offValues(r.raw).status).toBe('ok');
  });
});

describe('what the database allows for an alcohol value', () => {
  it('more than 100 % vol is refused, not stored', () => {
    const v = offValues({ basis: 'ml', kcal: 100, alcoholVol: 120 });
    expect(v).toEqual({ status: 'conflict', problems: [{ field: 'alcohol', kind: 'range' }] });
  });
  it('alcohol only counts for a drink', () => {
    const v = offValues({ basis: 'g', kcal: 100, alcoholVol: 40 });
    expect(v).toMatchObject({ status: 'ok', alcoholG: null });
  });
});
