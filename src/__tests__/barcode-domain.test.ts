import { checkDigit, parseBarcode, productCode, showBarcode } from '../domain/barcode';
import { KCAL_PER_KJ, offValues, SALT_PER_SODIUM, type OffRaw } from '../domain/off-values';
import { offWarnings } from '../domain/off-warnings';
import * as own from '../domain/own-food';

// Invented but valid codes (the last digit is the check digit).
const EAN13 = '5901234123457';
const EAN13_B = '4006381333931';
const EAN8 = '96385074';
const UPCA = '036000291452';

describe('check digit', () => {
  it('follows the GS1 rule (weights 3 and 1 from the right)', () => {
    expect(checkDigit('590123412345')).toBe(7);
    expect(checkDigit('9638507')).toBe(4);
    expect(checkDigit('03600029145')).toBe(2);
    expect(checkDigit('400638133393')).toBe(1);
    expect(checkDigit('0000000')).toBe(0);
  });
});

describe('parseBarcode', () => {
  it('reads EAN-13 as it is, EAN-8 as it is, and keeps the format that was read', () => {
    expect(parseBarcode(EAN13)).toEqual({ ok: true, code: EAN13, format: 'ean13', kind: 'product' });
    expect(parseBarcode(EAN13_B)).toMatchObject({ ok: true, code: EAN13_B, kind: 'product' });
    expect(parseBarcode(EAN8)).toEqual({ ok: true, code: EAN8, format: 'ean8', kind: 'product' });
  });
  it('stores UPC-A as 13 digits (a 0 in front) but remembers it was UPC-A; the same product has one spelling', () => {
    expect(parseBarcode(UPCA)).toEqual({ ok: true, code: `0${UPCA}`, format: 'upca', kind: 'product' });
    expect(parseBarcode(`0${UPCA}`)).toEqual({ ok: true, code: `0${UPCA}`, format: 'ean13', kind: 'product' });
  });
  it('ignores spaces and hyphens only', () => {
    expect(productCode(' 5901234 123457 ')).toBe(EAN13);
    expect(productCode('590-1234-123457')).toBe(EAN13);
    expect(parseBarcode('5901234x23457')).toEqual({ ok: false, problem: 'not-digits' });
    expect(parseBarcode('5901234.123457')).toEqual({ ok: false, problem: 'not-digits' });
  });
  it('refuses a wrong check digit, a wrong length, and nothing; it never "fixes" a code', () => {
    expect(parseBarcode('5901234123458')).toEqual({ ok: false, problem: 'check-digit' });
    expect(parseBarcode('96385075')).toEqual({ ok: false, problem: 'check-digit' });
    expect(parseBarcode('590123412345')).toEqual({ ok: false, problem: 'check-digit' });
    expect(parseBarcode('123456')).toEqual({ ok: false, problem: 'length' });
    expect(parseBarcode('59012341234570')).toEqual({ ok: false, problem: 'length' });
    expect(parseBarcode('')).toEqual({ ok: false, problem: 'empty' });
    expect(parseBarcode('  - ')).toEqual({ ok: false, problem: 'empty' });
    expect(parseBarcode(null)).toEqual({ ok: false, problem: 'empty' });
    expect(parseBarcode(5901234123457)).toEqual({ ok: false, problem: 'empty' });
  });
});

describe('in-store codes are not a product code', () => {
  const withCheck = (body: string) => body + checkDigit(body);
  it('EAN-13 starting 02, 04 or 2', () => {
    for (const body of ['023456789012', '040123456789', '200000000001', '212345678901', '299999999999']) {
      const code = withCheck(body);
      expect(parseBarcode(code)).toMatchObject({ ok: true, code, format: 'ean13', kind: 'internal' });
      expect(productCode(code)).toBeNull();
    }
  });
  it('EAN-13 starting 01, 03, 05, 3 are ordinary', () => {
    for (const body of ['010000000001', '030000000001', '050000000001', '300000000001']) expect(parseBarcode(withCheck(body))).toMatchObject({ kind: 'product' });
  });
  it('UPC-A starting 2 or 4 (it is 02.. / 04.. once the 0 is in front); other UPC-A are ordinary', () => {
    for (const body of ['21234567890', '41234567890']) {
      const r = parseBarcode(withCheck(body));
      expect(r).toMatchObject({ ok: true, format: 'upca', kind: 'internal' });
      expect(r.ok && r.code.startsWith('0')).toBe(true);
    }
    for (const body of ['01234567890', '03600029145', '11234567890', '31234567890', '51234567890']) expect(parseBarcode(withCheck(body))).toMatchObject({ format: 'upca', kind: 'product' });
  });
  it('the same code, read as UPC-A or as EAN-13 with a 0, is internal either way', () => {
    const upc = withCheck('21234567890');
    expect(parseBarcode(upc)).toMatchObject({ kind: 'internal' });
    expect(parseBarcode(`0${upc}`)).toMatchObject({ kind: 'internal' });
  });
  it('EAN-8 starting 0 or 2', () => {
    for (const body of ['0123456', '2123456', '0000001']) expect(parseBarcode(withCheck(body))).toMatchObject({ format: 'ean8', kind: 'internal' });
    for (const body of ['1123456', '3123456', '9638507']) expect(parseBarcode(withCheck(body))).toMatchObject({ format: 'ean8', kind: 'product' });
  });
});

describe('showBarcode', () => {
  it('groups digits for the screen only', () => {
    expect(showBarcode(EAN13)).toBe('5 901234 123457');
    expect(showBarcode(EAN8)).toBe('9638 5074');
    expect(showBarcode('12345')).toBe('12345');
  });
});

describe('offValues: Open Food Facts numbers -> per 100 g', () => {
  const base: OffRaw = { basis: 'g', kcal: 250, protein: 5, fat: 10, carbs: 30, fiber: 2, sugar: 8, satFat: 3, salt: 0.5 };
  it('keeps the numbers, a printed 0 stays 0, a missing number is null (never 0)', () => {
    const r = offValues({ basis: 'g', kcal: 0, protein: 0, fat: 0, carbs: 0.4, sugar: 0.4, salt: 0 });
    expect(r).toMatchObject({ status: 'ok', values: { kcal: 0, protein: 0, fat: 0, carbs: 0.4, sugar: 0.4, salt: 0, fiber: null, satFat: null } });
    expect(offValues({ basis: 'g', kcal: 100, protein: undefined })).toMatchObject({ status: 'ok', values: { protein: null, fat: null } });
  });
  it('kcal and salt of the product win; kJ and sodium only stand in when they are missing, and it is reported', () => {
    const own = offValues({ ...base, kj: 1500, sodiumG: 0.1 });
    expect(own).toMatchObject({ status: 'ok', values: { kcal: 250, salt: 0.5 }, derived: { kcalFromKj: false, saltFromSodium: false } });
    const standIn = offValues({ basis: 'g', kj: 1046, sodiumG: 0.4, protein: 5, fat: 10, carbs: 30 });
    expect(standIn).toMatchObject({ status: 'ok', values: { kcal: 250, salt: 1 }, derived: { kcalFromKj: true, saltFromSodium: true } });
    expect(offValues({ basis: 'g', kj: 0, protein: 1 })).toMatchObject({ values: { kcal: 0 }, derived: { kcalFromKj: true } });
  });
  it('rounds like the columns (kcal 1 decimal, others 3)', () => {
    expect(offValues({ basis: 'g', kcal: 250.26, protein: 5.12345 })).toMatchObject({ values: { kcal: 250.3, protein: 5.123 } });
  });
  it('100 ml is never taken for 100 g; an unclear basis is not either', () => {
    expect(offValues({ ...base, basis: 'liquid' })).toEqual({ status: 'needs-label', why: 'liquid' });
    expect(offValues({ ...base, basis: 'unknown' })).toEqual({ status: 'needs-label', why: 'unknown-basis' });
  });
  it('refuses what the database would refuse', () => {
    const conflict = (o: Partial<OffRaw>) => { const r = offValues({ ...base, ...o }); return r.status === 'conflict' ? r.problems : r; };
    expect(conflict({ sugar: 31 })).toEqual([{ field: 'sugar', kind: 'inconsistent' }]);
    expect(conflict({ sugar: 30.4 })).toMatchObject({ status: 'ok' }); // within the 0.5 g the database allows
    expect(conflict({ satFat: 10.6 })).toEqual([{ field: 'satFat', kind: 'inconsistent' }]);
    expect(conflict({ protein: 50, fat: 50, carbs: 50, sugar: 1, satFat: 1 })).toEqual([{ field: 'macros', kind: 'inconsistent' }]);
    expect(conflict({ kcal: 1001 })).toEqual([{ field: 'kcal', kind: 'range' }]);
    expect(conflict({ protein: 101, fat: 0, carbs: 0, sugar: 0, satFat: 0 })).toEqual([{ field: 'protein', kind: 'range' }]);
    expect(conflict({ kcal: -1 })).toEqual([{ field: 'kcal', kind: 'invalid' }]);
    expect(conflict({ kcal: Number.NaN })).toEqual([{ field: 'kcal', kind: 'invalid' }]);
    expect(conflict({ kcal: '250' as unknown as number })).toEqual([{ field: 'kcal', kind: 'invalid' }]);
    expect(conflict({ kcal: null, kj: 5000 })).toEqual([{ field: 'kj', kind: 'range' }]);
  });
  it('a product with no values at all is "empty", not a row of zeros', () => {
    expect(offValues({ basis: 'g' })).toEqual({ status: 'empty' });
    expect(offValues({ basis: 'g', kcal: null, protein: null })).toEqual({ status: 'empty' });
    expect(offValues({ basis: 'g', kcal: 0 })).toMatchObject({ status: 'ok' });
  });
  it('softer checks only warn: kcal far from protein, fat and carbohydrate', () => {
    const r = offValues({ ...base, kcal: 900 });
    expect(r.status === 'ok' && offWarnings(r.values).map((w) => w.kind)).toEqual(['kcal-mismatch']);
    const ok = offValues(base);
    expect(ok.status === 'ok' && offWarnings(ok.values)).toEqual([]);
  });
  it('the conversion constants are the ones of own products', () => {
    expect(KCAL_PER_KJ).toBe(own.KCAL_PER_KJ);
    expect(SALT_PER_SODIUM).toBe(own.SALT_PER_SODIUM);
  });
  it('OFF qualifiers ("<", "~") are kept for the fields that have a value; stand-ins are marked as such; unknown qualifiers are dropped', () => {
    const r = offValues({ ...base, marks: { salt: '<', protein: '~', fiber: '>=', sugar: 'weird' as never } });
    expect(r).toMatchObject({ status: 'ok', marks: { salt: '<', protein: '~', fiber: '>=' } });
    expect(r.status === 'ok' && Object.keys(r.marks).sort()).toEqual(['fiber', 'protein', 'salt']);
    const stand = offValues({ basis: 'g', kj: 1046, sodiumG: 0.4, protein: 5, fat: 10, carbs: 30, marks: { kj: '~', sodium: '~', fat: '<' } });
    expect(stand).toMatchObject({ status: 'ok', marks: { kcal: 'from_kj', salt: 'from_sodium', fat: '<', kcal_qualifier: '~', salt_qualifier: '~' } });
    const plain = offValues({ basis: 'g', kj: 1046, sodiumG: 0.4, protein: 5, fat: 10, carbs: 30 });
    expect(plain).toMatchObject({ status: 'ok', marks: { kcal: 'from_kj', salt: 'from_sodium' } });
    expect((plain as any).marks).not.toHaveProperty('kcal_qualifier');
    expect((plain as any).marks).not.toHaveProperty('salt_qualifier');
    const lt = offValues({ basis: 'g', kj: 1046, sodiumG: 0.4, protein: 5, fat: 10, carbs: 30, marks: { sodium: '<' } });
    expect(lt).toMatchObject({ marks: { salt: 'from_sodium', salt_qualifier: '<' } });
    // the product's own salt keeps its own mark and no qualifier of the sodium is added
    const own2 = offValues({ basis: 'g', salt: 1, sodiumG: 0.4, protein: 5, marks: { salt: '~', sodium: '<' } });
    expect((own2 as any).marks).toEqual({ salt: '~' });
    // a qualifier of a field with no value is not kept
    expect(offValues({ basis: 'g', kcal: 10, marks: { fiber: '<' } })).toMatchObject({ marks: {} });
  });
});
