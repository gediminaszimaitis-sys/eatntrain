import {
  draftFromLabel, emptyText, expectedKcal, findSameName, nameKey, parseLabelResponse, parseOwnFoodForm, textFromFood, toOwnFood, trustCap, valueColumns, warnings,
  type LabelNutrients, type LabelVariant, type Values,
} from '@/domain/own-food';

const N = (o: Partial<Record<string, number | null>> = {}, less: string[] = []): LabelNutrients =>
  ({ kj: null, kcal: null, protein_g: null, fat_g: null, carbs_g: null, sugar_g: null, sat_fat_g: null, fiber_g: null, salt_g: null, sodium_mg: null, ...o, less_than: less }) as LabelNutrients;
const V = (o: Partial<LabelVariant> = {}): LabelVariant => ({ form: 'as_sold', per_100g: null, per_100ml: null, per_portion: null, portion_g: null, portion_ml: null, ...o });
const LBL = { name: 'Jogurtas', brand: null };
const vals = (o: Partial<Values> = {}): Values => ({ kcal: null, protein: null, fat: null, carbs: null, fiber: null, sugar: null, satFat: null, salt: null, alcohol: null, ...o });
const ok = (r: ReturnType<typeof draftFromLabel>) => { if (r.status !== 'ok') throw new Error(r.status); return r.draft; };

describe('the form', () => {
  const text = (o: Partial<ReturnType<typeof emptyText>>) => ({ ...emptyText(), ...o });
  it('empty is unknown (null), a typed 0 is a real 0; comma or dot', () => {
    const r = parseOwnFoodForm('  Mano   jogurtas ', ' ', text({ kcal: '60,5', protein: '0', fat: '' }));
    expect(r).toMatchObject({ ok: true, name: 'Mano jogurtas', brand: null });
    if (r.ok) expect(r.values).toMatchObject({ kcal: 60.5, protein: 0, fat: null, carbs: null });
  });
  it('refuses what the database refuses, with the field named', () => {
    const r = parseOwnFoodForm('', '', text({ kcal: '1001', protein: 'abc', fat: '-1', carbs: '0,0001', sugar: '10', satFat: '6' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems).toMatchObject({ name: 'required', kcal: 'range', protein: 'invalid', fat: 'invalid', carbs: 'too-small' });
    const r2 = parseOwnFoodForm('x', '', text({ fat: '5', satFat: '6', carbs: '10', sugar: '11' }));
    if (!r2.ok) expect(r2.problems).toMatchObject({ satFat: 'sat-over-fat', sugar: 'sugar-over-carbs' });
    else throw new Error('should fail');
    const r3 = parseOwnFoodForm('x', '', text({ protein: '50', fat: '40', carbs: '20' }));
    if (!r3.ok) expect(r3.problems.sum).toBe('macros-over-100');
    else throw new Error('should fail');
  });
  it('a hair over (within 0,5) is allowed like in the database', () => {
    expect(parseOwnFoodForm('x', '', text({ fat: '5', satFat: '5,4' })).ok).toBe(true);
  });
});

describe('warnings', () => {
  it('kcal that agree with protein, fat and carbohydrate do not warn', () => {
    expect(warnings(vals({ kcal: 60, protein: 4, fat: 3, carbs: 5 }))).toEqual([]); // 16+27+20 = 63
  });
  it('a missed comma (35 instead of 3,5 g fat) is caught', () => {
    const w = warnings(vals({ kcal: 60, protein: 4, fat: 35, carbs: 5 }));
    expect(w).toEqual([expect.objectContaining({ kind: 'kcal-mismatch', kcal: 60 })]);
  });
  it('more than 15 % off warns, within 15 % does not; tiny values (under 10 kcal off) do not', () => {
    expect(warnings(vals({ kcal: 100, protein: 10, fat: 5, carbs: 10, fiber: 0 }))).toHaveLength(1); // expected 125, 25 off, allowed 18,75
    expect(warnings(vals({ kcal: 110, protein: 10, fat: 5, carbs: 10, fiber: 0 }))).toEqual([]); // 15 off
    expect(warnings(vals({ kcal: 5, protein: 0, fat: 0, carbs: 0.5, fiber: 0 }))).toEqual([]); // 3 off: rounding of a tiny value
  });
  it('is exact about the 15 %', () => {
    const base = { protein: 10, fat: 0, carbs: 10, fiber: 0 }; // 80 kcal
    expect(warnings(vals({ ...base, kcal: 90 }))).toEqual([]); // 10 off <= max(12, 10)
    expect(warnings(vals({ ...base, kcal: 92 }))).toEqual([]); // 12 off = exactly allowed
    expect(warnings(vals({ ...base, kcal: 93 }))).toHaveLength(1); // 13 off
  });
  it('fibre: when known it is counted (2 kcal/g); when unknown a range is accepted', () => {
    expect(expectedKcal(vals({ protein: 5, fat: 2, carbs: 40, fiber: 10 }))).toEqual({ low: 20 + 18 + 160 + 20, high: 20 + 18 + 160 + 20 });
    const range = expectedKcal(vals({ protein: 5, fat: 2, carbs: 40 }))!;
    expect(range.high - range.low).toBe(30); // up to 15 g fibre
    // 218 kcal with 10 g fibre known is fine; the same kcal without the fibre figure is fine too
    expect(warnings(vals({ kcal: 218, protein: 5, fat: 2, carbs: 40 }))).toEqual([]);
  });
  it('alcohol is counted (7 kcal/g), so a drink does not warn', () => {
    expect(warnings(vals({ kcal: 50, protein: 0, fat: 0, carbs: 3, alcohol: 5, fiber: 0 }))).toEqual([]); // 12 + 35 = 47
    expect(warnings(vals({ kcal: 50, protein: 0, fat: 0, carbs: 3, fiber: 0 }))).toHaveLength(1); // the same without the alcohol figure
  });
  it('sugar above carbohydrate and saturates above fat warn', () => {
    expect(warnings(vals({ carbs: 4, sugar: 4.2 }))).toEqual([{ kind: 'sugar-over-carbs' }]);
    expect(warnings(vals({ fat: 3, satFat: 3.2 }))).toEqual([{ kind: 'sat-over-fat' }]);
  });
  it('no check when something needed is unknown', () => {
    expect(warnings(vals({ kcal: 500, protein: 1, fat: 1 }))).toEqual([]);
    expect(warnings(vals({ protein: 1, fat: 1, carbs: 1 }))).toEqual([]);
  });
});

describe('a label turned into form values', () => {
  it('prefers the 100 g column and says so', () => {
    const d = ok(draftFromLabel(V({ per_100g: N({ kcal: 60, protein_g: 4, fat_g: 3.5, carbs_g: 5, salt_g: 0.1 }), per_portion: N({ kcal: 75 }), portion_g: 125 }), LBL));
    expect(d.text).toMatchObject({ kcal: '60', protein: '4', fat: '3,5', carbs: '5', salt: '0,1', fiber: '' });
    expect(d.provenance).toMatchObject({ column: 'per_100g', portionG: null, kcalFromKj: null, saltFromSodium: null });
  });
  it('only a portion with grams: scaled x 100 / grams, and says from what', () => {
    const d = ok(draftFromLabel(V({ per_portion: N({ kcal: 75, protein_g: 5, fat_g: 3.75 }), portion_g: 125 }), LBL));
    expect(d.text).toMatchObject({ kcal: '60', protein: '4', fat: '3' });
    expect(d.provenance).toMatchObject({ column: 'per_portion', portionG: 125 });
    expect(d.text.fat).toBe('3');
  });
  it('per 100 ml is never taken as 100 g: the weight of 100 ml is asked for', () => {
    const v = V({ per_100ml: N({ kcal: 40, protein_g: 3.4 }) });
    expect(draftFromLabel(v, LBL)).toEqual({ status: 'needs-density', basis: 'per_100ml' });
    const d = ok(draftFromLabel(v, LBL, { gramsPer100ml: 103 }));
    expect(d.text.kcal).toBe('38,8'); // 40 x 100 / 103
    expect(d.provenance).toMatchObject({ column: 'per_100ml', gramsPer100ml: 103 });
  });
  it('a portion in ml needs the weight of 100 ml too', () => {
    const v = V({ per_portion: N({ kcal: 100 }), portion_ml: 250 });
    expect(draftFromLabel(v, LBL)).toEqual({ status: 'needs-density', basis: 'per_portion_ml' });
    const d = ok(draftFromLabel(v, LBL, { gramsPer100ml: 100 }));
    expect(d.text.kcal).toBe('40');
    expect(d.provenance).toMatchObject({ portionMl: 250, portionG: 250 });
  });
  it('a portion without any weight cannot be used', () => {
    expect(draftFromLabel(V({ per_portion: N({ kcal: 75 }) }), LBL)).toEqual({ status: 'none' });
  });
  it('only kJ: kcal = kJ / 4,184, marked as converted; printed kcal is never overwritten', () => {
    const d = ok(draftFromLabel(V({ per_100g: N({ kj: 1000 }) }), LBL));
    expect(d.text.kcal).toBe('239,0'.replace(',0', ''));
    expect(d.provenance.kcalFromKj).toBe(1000);
    const both = ok(draftFromLabel(V({ per_100g: N({ kj: 1000, kcal: 240 }) }), LBL));
    expect(both.text.kcal).toBe('240');
    expect(both.provenance.kcalFromKj).toBeNull();
  });
  it('only sodium: salt = sodium x 2,5; printed salt is never overwritten', () => {
    const d = ok(draftFromLabel(V({ per_100g: N({ kcal: 10, sodium_mg: 400 }) }), LBL));
    expect(d.text.salt).toBe('1');
    expect(d.provenance.saltFromSodium).toBe(400);
    const both = ok(draftFromLabel(V({ per_100g: N({ kcal: 10, sodium_mg: 400, salt_g: 1.1 }) }), LBL));
    expect(both.text.salt).toBe('1,1');
    expect(both.provenance.saltFromSodium).toBeNull();
  });
  it('conversions are applied after scaling a portion', () => {
    const d = ok(draftFromLabel(V({ per_portion: N({ kj: 500, sodium_mg: 200 }), portion_g: 50 }), LBL));
    expect(d.text.kcal).toBe('239'); // 1000 kJ per 100 g
    expect(d.text.salt).toBe('1'); // 400 mg per 100 g
  });
  it('"< 0,5 g" stays 0,5 and is listed as an upper limit; unknown stays empty (never 0)', () => {
    const d = ok(draftFromLabel(V({ per_100g: N({ kcal: 20, fat_g: 0.5, sugar_g: 0.5 }, ['fat_g', 'sugar_g']) }), LBL));
    expect(d.text.fat).toBe('0,5');
    expect(d.provenance.upper).toEqual(['fat', 'sugar']);
    expect(d.text.protein).toBe('');
  });
  it('carries the name and brand of the label', () => {
    const d = ok(draftFromLabel(V({ per_100g: N({ kcal: 1 }) }), { name: 'Sūris', brand: 'Marka' }));
    expect(d).toMatchObject({ name: 'Sūris', brand: 'Marka' });
  });
});

describe('the answer of the function', () => {
  const answer = (variants: unknown) => ({ mode: 'label', request_id: 'r', model: 'm', dropped: 1, label: { name: ' Sūris ', brand: null, variants } });
  it('is read strictly', () => {
    const r = parseLabelResponse(answer([{ form: 'dry', per_100g: { kcal: 300, less_than: ['kcal', 'fat_g'] }, per_100ml: null, per_portion: null, portion_g: -1, portion_ml: null }, 'x']))!;
    expect(r.label.name).toBe('Sūris');
    expect(r.label.variants).toHaveLength(1);
    expect(r.label.variants[0].per_100g).toMatchObject({ kcal: 300, fat_g: null, less_than: ['kcal'] });
    expect(r.label.variants[0].portion_g).toBeNull();
    expect(r.dropped).toBe(1);
  });
  it('anything else is not an answer', () => {
    expect(parseLabelResponse(null)).toBeNull();
    expect(parseLabelResponse({ items: [] })).toBeNull();
    expect(parseLabelResponse({ mode: 'label', label: { variants: 'x' } })).toBeNull();
    expect(parseLabelResponse(answer([{ form: 'x', per_100g: { kcal: 'a' }, per_100ml: null, per_portion: null }]))!.label.variants).toEqual([]);
  });
});

describe('a stored product', () => {
  const row = { id: 'a', name: 'Mano', brand: 'M', verification: 'unverified', value_origin: 'manual', form: null, label_checked_at: null, kcal_per100: '60.0', protein_g_per100: null, fat_g_per100: '3.500', carbs_g_per100: 5, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: '0', extra_nutrients: { alcohol_g: 2 }, deleted_at: null };
  it('keeps unknown as null and a real 0 as 0', () => {
    const f = toOwnFood(row);
    expect(f.per100).toMatchObject({ kcal: 60, protein: null, fat: 3.5, salt: 0 });
    expect(f.source).toBe('own');
    expect(f.own).toMatchObject({ origin: 'manual', verified: false, alcohol: 2, brand: 'M' });
    expect(textFromFood(f)).toMatchObject({ kcal: '60', protein: '', fat: '3,5', salt: '0', alcohol: '2' });
  });
  it('writes only known alcohol into extra_nutrients', () => {
    expect(valueColumns(vals({ kcal: 1, alcohol: null })).extra_nutrients).toEqual({});
    expect(valueColumns(vals({ alcohol: 4 })).extra_nutrients).toEqual({ alcohol_g: 4 });
  });
  it('trust: only a ticked label product is verified; an unchecked AI guess is unclear', () => {
    expect(trustCap(toOwnFood({ ...row, verification: 'verified', value_origin: 'label' }))).toBe('verified');
    expect(trustCap(toOwnFood(row))).toBe('estimated');
    expect(trustCap(toOwnFood({ ...row, value_origin: 'ai_guess' }))).toBe('unclear');
    expect(trustCap(toOwnFood({ ...row, value_origin: null }))).toBe('estimated');
    expect(trustCap({ source: 'usda' })).toBe('verified');
  });
});

describe('same name', () => {
  it('ignores case, accents, spaces and punctuation', () => {
    expect(nameKey('  Mano   Jogurtas! ')).toBe('mano jogurtas');
    expect(nameKey('Kiaušinis')).toBe(nameKey('kiausinis'));
    const foods = [{ id: '1', name: 'Kiaušinis' }, { id: '2', name: 'Duona' }];
    expect(findSameName(foods, 'KIAUSINIS')?.id).toBe('1');
    expect(findSameName(foods, 'kiaušinis', '1')).toBeNull();
    expect(findSameName(foods, '  ')).toBeNull();
    expect(findSameName(foods, 'Sūris')).toBeNull();
  });
});

describe('matchesName (own product search)', () => {
  const { matchesName } = jest.requireActual('@/domain/own-food') as typeof import('@/domain/own-food');
  it('ignores accents and case, and every word must be present in any order', () => {
    expect(matchesName('Varškė 5 %', 'varske')).toBe(true);
    expect(matchesName('Graikiškas jogurtas', 'JOGURTAS graikiskas')).toBe(true);
    expect(matchesName('Graikiškas jogurtas', 'jogurtas varske')).toBe(false);
    expect(matchesName('Kefyras', '  ')).toBe(false);
  });
});
