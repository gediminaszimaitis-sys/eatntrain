/** @jest-environment node */
// The reader of the Open Food Facts v3.6 answer, tried on REAL answers saved on 2026-12-20 (src/__tests__/fixtures/off) and on changed copies.
import { readFileSync } from 'fs';

import { offValues } from '../domain/off-values';
import { cleanText, readOffReply } from '../../supabase/functions/barcode-lookup/off-reply.ts';

const fx = (n: string): any => JSON.parse(readFileSync(`src/__tests__/fixtures/off/${n}.json`, 'utf8'));
const read = (n: string, code: string) => readOffReply(fx(n), code);
const product = (n: string, code: string) => {
  const r = read(n, code);
  if (r.kind !== 'product') throw new Error(`not a product: ${JSON.stringify(r)}`);
  return r;
};

describe('real products', () => {
  it('Nutella: values of the maker per 100 g, the "~" kept, a different source for fibre is fine', () => {
    const r = product('nutella', '3017620422003');
    expect(r.liquid).toBeNull();
    expect(r.raw.basis).toBe('g');
    expect(r.raw.kcal).toBe(539);
    expect(r.name).toBe('Nutella');
    expect(r.brand).toBe('Ferrero');
    const v = offValues(r.raw);
    expect(v.status).toBe('ok');
  });
  it('Barilla spaghetti and the other solid products give numbers', () => {
    for (const [n, c] of [['barilla', '8076800195057'], ['pudding', '4056489216162'], ['choco', '20995553'], ['pringles', '5053990101573']] as const) {
      const r = product(n, c);
      expect(r.liquid).toBeNull();
      expect(offValues(r.raw).status).toBe('ok');
    }
  });
  it('a drink is recognised although the aggregated set says "100g" (cola, almond drink)', () => {
    for (const [n, c] of [['cola', '5449000000996'], ['almond', '5411188112709']] as const) {
      const j = fx(n);
      expect(j.product.nutrition.aggregated_set.per).toBe('100g');
      const r = product(n, c);
      expect(r.liquid).not.toBeNull();
      expect(r.raw.basis).toBe('ml');
      expect(offValues(r.raw)).toMatchObject({ status: 'ok', basis: 'ml' });
      expect(r.servingG).toBeNull();
    }
  });
  it('the Cyrillic name is kept as it is', () => {
    expect(product('choco', '20995553').name).toBe('Шоколад 85% какаова маса');
  });
  it('a product that is not found is "not_found"', () => {
    expect(read('notfound', '4770000000015')).toEqual({ kind: 'not_found' });
  });
  it('the code in the answer is compared without leading zeros', () => {
    expect(read('choco', '0000020995553').kind).toBe('product');
    expect(read('choco', '20995554')).toEqual({ kind: 'bad_reply', why: 'other code' });
  });
});

describe('a known product without numbers', () => {
  const variants: [string, (j: any) => void][] = [
    ['no nutrition', (j) => { delete j.product.nutrition; }],
    ['nutrition null', (j) => { j.product.nutrition = null; }],
    ['nutrition empty', (j) => { j.product.nutrition = {}; }],
    ['no aggregated_set', (j) => { delete j.product.nutrition.aggregated_set; }],
    ['empty aggregated_set', (j) => { j.product.nutrition.aggregated_set = {}; }],
    ['no nutrients', (j) => { delete j.product.nutrition.aggregated_set.nutrients; }],
    ['empty nutrients', (j) => { j.product.nutrition.aggregated_set.nutrients = {}; }],
  ];
  it.each(variants)('%s: the names are kept and it is "no numbers", not "not understood"', (_n, change) => {
    const j = fx('barilla');
    change(j);
    const r = readOffReply(j, '8076800195057');
    expect(r).toMatchObject({ kind: 'product', noNutrition: true, name: 'Spaghetti Nº5', brand: 'Barilla' });
  });
  it('an unknown schema_version still wins over a missing block', () => {
    const j = fx('barilla');
    delete j.product.nutrition;
    j.product.schema_version = 1;
    expect(readOffReply(j, '8076800195057').kind).toBe('bad_reply');
  });
});

describe('the state of the reply', () => {
  it('success_with_warnings is used, the state and the number of warnings are reported', () => {
    const j = fx('barilla');
    j.status = 'success_with_warnings';
    j.warnings = [{ message: 'a' }, { message: 'b' }];
    expect(readOffReply(j, '8076800195057')).toMatchObject({ kind: 'product', replyStatus: 'success_with_warnings', warnings: 2 });
    j.warnings = 'x';
    expect(readOffReply(j, '8076800195057')).toMatchObject({ warnings: 0 });
  });
  it('the other checks still apply with warnings', () => {
    const j = fx('barilla');
    j.status = 'success_with_warnings';
    j.product.schema_version = 7;
    expect(readOffReply(j, '8076800195057').kind).toBe('bad_reply');
    const k = fx('barilla');
    k.status = 'success_with_warnings';
    expect(readOffReply(k, '8076800195058')).toEqual({ kind: 'bad_reply', why: 'other code' });
  });
  it('"not found" is told by the result, whatever the status', () => {
    expect(readOffReply({ status: 'failure', result: { id: 'product_not_found' } }, '4770000000015')).toEqual({ kind: 'not_found' });
  });
});

describe('what is not understood', () => {
  it('an unknown schema_version', () => {
    const j = fx('barilla');
    j.product.schema_version = 1005;
    expect(readOffReply(j, '8076800195057')).toEqual({ kind: 'bad_reply', why: 'schema_version 1005' });
    delete j.product.schema_version;
    expect(readOffReply(j, '8076800195057')).toEqual({ kind: 'bad_reply', why: 'schema_version missing' });
  });
  it('other shapes', () => {
    expect(readOffReply(null, '8076800195057').kind).toBe('bad_reply');
    expect(readOffReply([], '8076800195057').kind).toBe('bad_reply');
    for (const status of ['failure', 'success_with_errors', 'ok', undefined]) {
      const j = fx('barilla');
      j.status = status;
      expect(readOffReply(j, '8076800195057')).toEqual({ kind: 'bad_reply', why: 'status' });
    }
    const k0 = fx('barilla');
    for (const bad of ['text', 5, [1], true]) {
      const a = fx('barilla');
      a.product.nutrition = bad;
      expect(readOffReply(a, '8076800195057')).toEqual({ kind: 'bad_reply', why: 'nutrition structure' });
      const b = fx('barilla');
      b.product.nutrition.aggregated_set = bad;
      expect(readOffReply(b, '8076800195057')).toEqual({ kind: 'bad_reply', why: 'nutrition structure' });
      const c = fx('barilla');
      c.product.nutrition.aggregated_set.nutrients = bad;
      expect(readOffReply(c, '8076800195057')).toEqual({ kind: 'bad_reply', why: 'nutrition structure' });
    }
    const d = fx('barilla');
    d.product.nutrition.input_sets = 'x';
    expect(readOffReply(d, '8076800195057')).toEqual({ kind: 'bad_reply', why: 'nutrition structure' });
    expect(k0.product.nutrition).toBeTruthy();
    const k = fx('barilla');
    k.product = 5;
    expect(readOffReply(k, '8076800195057')).toEqual({ kind: 'bad_reply', why: 'no product' });
  });
});

describe('which numbers are taken', () => {
  const base = () => fx('barilla');
  it('an estimate is never used and is counted', () => {
    const j = base();
    const kcal = j.product.nutrition.aggregated_set.nutrients['energy-kcal'];
    kcal.source = 'estimate';
    kcal.modifier = '~';
    const r = readOffReply(j, '8076800195057');
    if (r.kind !== 'product') throw new Error('x');
    expect(r.raw.kcal).toBeNull();
    expect(r.ignored.estimated).toBeGreaterThanOrEqual(1);
  });
  it('only manufacturer / packaging; per 100 g; the expected unit', () => {
    const j = base();
    const n = j.product.nutrition.aggregated_set.nutrients;
    n.proteins.source = 'usda';
    n.fat.source_per = 'serving';
    n.carbohydrates.unit = 'mg';
    const r = readOffReply(j, '8076800195057');
    if (r.kind !== 'product') throw new Error('x');
    expect(r.raw.protein).toBeNull();
    expect(r.raw.fat).toBeNull();
    expect(r.raw.carbs).toBeNull();
    expect(r.ignored).toMatchObject({ source: 1, per: 1, unit: 1 });
  });
  it('a printed 0 stays 0 and a missing number is null', () => {
    const j = base();
    const n = j.product.nutrition.aggregated_set.nutrients;
    n.fiber = { ...n.fiber, value: 0, unit: 'g', source: 'packaging', source_per: '100g' };
    delete n.sugars;
    const r = readOffReply(j, '8076800195057');
    if (r.kind !== 'product') throw new Error('x');
    expect(r.raw.fiber).toBe(0);
    expect(r.raw.sugar).toBeNull();
  });
  it('the qualifier is kept; an unknown qualifier leaves the number out', () => {
    const j = base();
    const n = j.product.nutrition.aggregated_set.nutrients;
    n.salt = { value: 0.1, unit: 'g', modifier: '<', source: 'packaging', source_per: '100g' };
    n.sugars = { value: 3, unit: 'g', modifier: '!', source: 'packaging', source_per: '100g' };
    const r = readOffReply(j, '8076800195057');
    if (r.kind !== 'product') throw new Error('x');
    expect(r.raw.salt).toBe(0.1);
    expect(r.raw.marks?.salt).toBe('<');
    expect(r.raw.sugar).toBeNull();
    expect(r.ignored.modifier).toBe(1);
  });
  it('a serving or "as prepared" aggregated set is not taken for 100 g', () => {
    const j = base();
    j.product.nutrition.aggregated_set.per = 'serving';
    const r = readOffReply(j, '8076800195057');
    if (r.kind !== 'product') throw new Error('x');
    expect(r.raw.basis).toBe('unknown');
    expect(offValues(r.raw).status).toBe('needs-label');
    const k = base();
    k.product.nutrition.aggregated_set.preparation = 'prepared';
    const s = readOffReply(k, '8076800195057');
    if (s.kind !== 'product') throw new Error('x');
    expect(s.raw.basis).toBe('unknown');
  });
  it('a drink by the aggregated per 100ml, by the quantity, or by a serving in ml', () => {
    const a = base();
    a.product.nutrition.aggregated_set.per = '100ml';
    const b = base();
    b.product.quantity = '1,5 L';
    const c = base();
    c.product.serving_size = '250 ml';
    // only estimates are left as sets: the text alone decides, cautiously
    for (const j of [b, c]) j.product.nutrition.input_sets = j.product.nutrition.input_sets.filter((x: any) => x.source === 'estimate');
    for (const j of [a, b, c]) {
      const r = readOffReply(j, '8076800195057');
      if (r.kind !== 'product') throw new Error('x');
      expect(r.raw.basis).toBe('liquid'); // it looks like a drink but no usable per 100 ml set exists: label photo / typing
      expect(offValues(r.raw)).toEqual({ status: 'needs-label', why: 'liquid' });
    }
    // ice cream: "500 ml" in the text, values per 100 g by the maker / packaging, nothing in ml -> a food, 100 g values are used
    for (const src of ['manufacturer', 'packaging']) {
      const e = base();
      e.product.quantity = '500 ml';
      e.product.serving_size = '1 portion (60 ml)';
      e.product.nutrition.input_sets = e.product.nutrition.input_sets.filter((x: any) => x.per === '100g');
      e.product.nutrition.input_sets[0].source = src;
      const r2 = readOffReply(e, '8076800195057');
      if (r2.kind !== 'product') throw new Error('x');
      expect(r2.liquid).toBeNull();
      expect(r2.raw.basis).toBe('g');
    }
    // the same text but only an estimate set per 100 g (or none): cautious, a drink
    const f = base();
    f.product.quantity = '500 ml';
    f.product.nutrition.input_sets = f.product.nutrition.input_sets.filter((x: any) => x.source === 'estimate');
    const r3 = readOffReply(f, '8076800195057');
    if (r3.kind !== 'product') throw new Error('x');
    expect(r3.raw.basis).toBe('liquid');
    const g = base();
    g.product.quantity = '500 ml';
    g.product.nutrition.input_sets = [];
    expect((readOffReply(g, '8076800195057') as any).raw.basis).toBe('liquid');
    // a set in ml from the maker beats everything, also next to a 100 g set
    const h = base();
    h.product.nutrition.input_sets.push({ per: '100ml', per_quantity: 100, per_unit: 'ml', preparation: 'as_sold', source: 'packaging' });
    expect((readOffReply(h, '8076800195057') as any).raw.basis).toBe('liquid'); // a set with no numbers in it cannot be read
    h.product.nutrition.input_sets[h.product.nutrition.input_sets.length - 1].nutrients = { 'energy-kcal': { unit: 'kcal', value: 40 } };
    expect((readOffReply(h, '8076800195057') as any).raw.basis).toBe('ml');
    const d = base();
    d.product.quantity = '500 g';
    const r = readOffReply(d, '8076800195057');
    if (r.kind !== 'product') throw new Error('x');
    expect(r.raw.basis).toBe('g');
  });
  it('a serving in grams is taken only for a solid', () => {
    const j = base();
    j.product.serving_quantity = 85;
    j.product.serving_size = '1 serving (85 g)';
    const r = readOffReply(j, '8076800195057');
    if (r.kind !== 'product') throw new Error('x');
    expect(r.servingG).toBe(85);
  });
});

describe('names', () => {
  const withNames = (p: Record<string, unknown>) => {
    const j = fx('barilla');
    for (const k of ['product_name_lt', 'product_name', 'product_name_en', 'generic_name', 'brands']) delete j.product[k];
    Object.assign(j.product, p);
    const r = readOffReply(j, '8076800195057');
    if (r.kind !== 'product') throw new Error('x');
    return r;
  };
  it('Lithuanian first, then the product name, English, generic', () => {
    expect(withNames({ product_name_lt: 'Makaronai', product_name: 'Pasta' }).name).toBe('Makaronai');
    expect(withNames({ product_name: 'Pasta', product_name_en: 'Spaghetti' }).name).toBe('Pasta');
    expect(withNames({ product_name: '  ', product_name_en: 'Spaghetti' }).name).toBe('Spaghetti');
    expect(withNames({ generic_name: 'Durum pasta' }).name).toBe('Durum pasta');
    expect(withNames({}).name).toBeNull();
  });
  it('the brand is the first of the list', () => {
    expect(withNames({ product_name: 'x', brands: 'Barilla, Other' }).brand).toBe('Barilla');
  });
  it('text is cleaned and limited', () => {
    expect(cleanText('  a\u202eb\u200bc\n\td  ', 50)).toBe('a b c d');
    expect(cleanText('x'.repeat(300), 200)).toHaveLength(200);
    expect(cleanText('\u0007', 10)).toBeNull();
    expect(cleanText(5, 10)).toBeNull();
    expect(cleanText('😀'.repeat(300), 200)).toBe('😀'.repeat(200));
  });
});
