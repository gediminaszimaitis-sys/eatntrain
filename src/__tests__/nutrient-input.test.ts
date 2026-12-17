import { importNutrient, parseNutrientInput } from '@/domain/nutrient-input';

const value = (raw: unknown, options?: Parameters<typeof parseNutrientInput>[1]) => {
  const r = parseNutrientInput(raw, options);
  if (!r.ok) throw new Error(`unexpected error: ${r.reason}`);
  return r.value;
};
const reason = (raw: unknown, options?: Parameters<typeof parseNutrientInput>[1]) => {
  const r = parseNutrientInput(raw, options);
  return r.ok ? 'ok' : r.reason;
};

describe('an empty field is unknown (null), a typed 0 stays 0', () => {
  it.each([[''], ['   '], ['\u00a0'], [null], [undefined]])('%j -> null', (raw) => {
    expect(value(raw)).toBeNull();
  });

  it.each([['0'], ['0,0'], ['0.00'], [0], [' 0 '], ['-0'], [-0]])('%j -> 0 (not null)', (raw) => {
    const v = value(raw);
    expect(v).toBe(0);
    expect(Object.is(v, -0)).toBe(false);
  });

  it('reads a decimal comma and thousands spaces', () => {
    expect(value('12,5')).toBe(12.5);
    expect(value('1 250')).toBe(1250);
    expect(value('1\u00a0250,4')).toBe(1250.4);
    expect(value('.5')).toBe(0.5);
    expect(value(' 7. ')).toBe(7);
  });

  it('keeps the decimals the database keeps (3 per 100 g, 1 for kcal, up to 6 for a whole portion)', () => {
    expect(value('12,3456')).toBe(12.346);
    expect(value('0,04')).toBe(0.04);
    expect(value('0,13')).toBe(0.13);
    expect(value('0,004')).toBe(0.004);
    expect(value('52,45', { decimals: 1 })).toBe(52.5);
    expect(value('650,555', { decimals: 2 })).toBe(650.56);
    expect(value('0,000123', { decimals: 6 })).toBe(0.000123);
  });

  it('a positive amount too small to keep is an error, never a silent 0', () => {
    expect(reason('0,0004')).toBe('too-small');
    expect(reason('0,04', { decimals: 1 })).toBe('too-small');
    expect(reason(0.0000001, { decimals: 6 })).toBe('too-small');
    expect(value('0,0005')).toBe(0.001); // rounds up, still a real amount
    expect(value('0')).toBe(0);
  });
});

describe('wrong input is an error, never a silent null or 0', () => {
  it.each([['abc'], ['12abc'], ['1.2.3'], ['--5'], ['5-'], ['0x10'], ['1e3'], ['∞'], ['Infinity'], [NaN], [Infinity], [{}], [[]], [true]])(
    '%j -> not-a-number',
    (raw) => expect(reason(raw)).toBe('not-a-number'),
  );
  it('refuses negative values', () => {
    expect(reason('-1')).toBe('negative');
    expect(reason(-0.1)).toBe('negative');
  });
  it('refuses impossible sizes', () => {
    expect(reason('100001')).toBe('too-large');
    expect(reason('101', { max: 100 })).toBe('too-large');
    expect(value('100', { max: 100 })).toBe(100);
  });
});

describe('the whole way: what is typed or imported -> what is written', () => {
  const FIELDS = ['kcal', 'protein_g', 'fat_g', 'sugar_g'] as const;
  const toRow = (input: Record<string, unknown>) =>
    Object.fromEntries(FIELDS.map((f) => [f, value(input[f])]));

  it('the form: an empty field is null, 0 stays 0', () => {
    expect(toRow({ kcal: '52', protein_g: '', fat_g: '0', sugar_g: '0,0' })).toEqual({ kcal: 52, protein_g: null, fat_g: 0, sugar_g: 0 });
  });

  it('an import record: a missing, null or empty value is null; a 0 stays 0', () => {
    expect(importNutrient(undefined)).toEqual({ ok: true, value: null });
    expect(toRow({ kcal: 250, protein_g: undefined, fat_g: null, sugar_g: 0 })).toEqual({ kcal: 250, protein_g: null, fat_g: null, sugar_g: 0 });
    expect(toRow({ kcal: '250', protein_g: '', fat_g: '0' })).toEqual({ kcal: 250, protein_g: null, fat_g: 0, sugar_g: null });
  });
});
