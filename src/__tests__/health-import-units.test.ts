/** @jest-environment node */
// The Apple Health import: units, numbers and moments (pure functions of the Edge Function health-import).
import { sha256Hex } from '../../supabase/functions/health-import/hash.ts';
import { convert, parseMoment, parseValue, RANGE, roundHalfUp, unitFactor } from '../../supabase/functions/health-import/units.ts';

describe('the hash of the key', () => {
  it('is the lower case hex SHA-256 of the WHOLE text (known vectors)', async () => {
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const h = await sha256Hex('eth_abcd1234_' + 'x'.repeat(43));
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toBe(await sha256Hex('eth_abcd1234_' + 'x'.repeat(44)));
  });
});

describe('unit names', () => {
  it.each(['kg', 'KG', ' Kg ', 'kilogram', 'kilograms', 'lb', 'lbs', 'LBS', 'pound', 'pounds', 'g', 'gram', 'grams'])('weight accepts %p', (u) => {
    expect(unitFactor('weight', u)).not.toBeNull();
  });
  it.each(['ml', 'mL', 'milliliter', 'milliliters', 'millilitre', 'millilitres', 'l', 'L', 'liter', 'liters', 'litre', 'litres', 'fl oz', 'FL OZ', 'fl. oz.', 'Fl.Oz.', 'fl  oz', 'floz', 'fluid ounce', 'fluid ounces'])('water accepts %p', (u) => {
    expect(unitFactor('water', u)).not.toBeNull();
  });
  it('the factors are the right ones', () => {
    expect(unitFactor('weight', 'kg')).toBe(1000);
    expect(unitFactor('weight', 'lb')).toBe(453.59237);
    expect(unitFactor('weight', 'g')).toBe(1);
    expect(unitFactor('water', 'ml')).toBe(1);
    expect(unitFactor('water', 'l')).toBe(1000);
    expect(unitFactor('water', 'fl oz')).toBe(29.5735295625);
  });
  it('a mass unit is never water and a volume unit never weight (there is no density)', () => {
    for (const u of ['kg', 'lb', 'g', 'pounds']) expect(unitFactor('water', u)).toBeNull();
    for (const u of ['ml', 'l', 'fl oz', 'liters']) expect(unitFactor('weight', u)).toBeNull();
  });
  it.each([undefined, null, 5, '', ' ', 'oz', 'stone', 'st', 'cup', 'cups', 'kgs', 'mg', 'dl', 'tbsp', '__proto__', 'constructor', 'toString'])('refuses %p', (u) => {
    expect(unitFactor('weight', u)).toBeNull();
    expect(unitFactor('water', u)).toBeNull();
  });
});

describe('numbers', () => {
  it.each([[84.3, 84.3], ['84.3', 84.3], ['84,3', 84.3], [' 84,3 ', 84.3], ['\u00a084.3\u00a0', 84.3], ['0,5', 0.5], ['100', 100], [1, 1], ['007', 7]])('%p -> %p', (raw, n) => {
    expect(parseValue(raw)).toBe(n);
  });
  it.each([NaN, Infinity, -Infinity, 0, -1, -0.5, '0', '-5', '', ' ', 'abc', '8 4', '84,3,1', '84.3.1', '1,000.5', '1.000,5', '1e3', '+5', '.5', '5.', ',5', '0x10', null, undefined, true, {}, [], [84]])('refuses %p', (raw) => {
    expect(parseValue(raw)).toBeNull();
  });
});

describe('rounding half up', () => {
  it('rounds .5 up and below .5 down', () => {
    expect(roundHalfUp(80.5)).toBe(81);
    expect(roundHalfUp(80.49)).toBe(80);
    expect(roundHalfUp(0.5)).toBe(1);
    expect(roundHalfUp(250)).toBe(250);
  });
  it('an exact half that floating point loses is still a half (32.0025 kg = 32002.5 g)', () => {
    expect(32.0025 * 1000).toBe(32002.499999999996); // the trap
    expect(Math.round(32.0025 * 1000)).toBe(32002); // what plain rounding would give
    expect(roundHalfUp(32.0025 * 1000)).toBe(32003);
  });
});

describe('convert', () => {
  const ok = (kind: 'weight' | 'water', v: unknown, u: unknown) => {
    const c = convert(kind, v, u);
    return c.ok ? c.amount : c.reason;
  };
  it('weight to whole grams', () => {
    expect(ok('weight', 84.3, 'kg')).toBe(84300);
    expect(ok('weight', '84,3', 'kg')).toBe(84300);
    expect(ok('weight', 185, 'lb')).toBe(83915); // 185 * 453.59237 = 83914.59845
    expect(ok('weight', 80000, 'g')).toBe(80000);
    expect(ok('weight', 84.3005, 'kg')).toBe(84301);
    expect(ok('weight', 32.0025, 'kg')).toBe(32003);
    expect(ok('weight', 84.3004, 'kg')).toBe(84300);
    expect(ok('weight', 80000.5, 'g')).toBe(80001);
  });
  it('water to whole millilitres', () => {
    expect(ok('water', 250, 'ml')).toBe(250);
    expect(ok('water', '0,33', 'l')).toBe(330);
    expect(ok('water', 8, 'fl oz')).toBe(237); // 236.58823650
    expect(ok('water', 1, 'fl oz')).toBe(30); // 29.5735...
    expect(ok('water', 16.9, 'fl. oz.')).toBe(500); // 499.8...
    expect(ok('water', 0.5, 'ml')).toBe(1);
    expect(ok('water', 0.49, 'ml')).toBe('out_of_range'); // rounds to 0
  });
  it('the range is checked AFTER the conversion, with the limits of the table', () => {
    expect(RANGE).toEqual({ weight: { min: 20000, max: 400000 }, water: { min: 1, max: 5000 } });
    expect(ok('weight', 20, 'kg')).toBe(20000);
    expect(ok('weight', 19.99, 'kg')).toBe('out_of_range');
    expect(ok('weight', 400, 'kg')).toBe(400000);
    expect(ok('weight', 400.01, 'kg')).toBe('out_of_range');
    expect(ok('weight', 44, 'lb')).toBe('out_of_range'); // 19958 g < 20 kg
    expect(ok('weight', 45, 'lb')).toBe(20412); // 20411.66 g
    expect(ok('weight', 20, 'g')).toBe('out_of_range');
    expect(ok('water', 5000, 'ml')).toBe(5000);
    expect(ok('water', 5001, 'ml')).toBe('out_of_range');
    expect(ok('water', 5, 'l')).toBe(5000);
    expect(ok('water', 6, 'l')).toBe('out_of_range');
    expect(ok('water', 1e300, 'l')).toBe('out_of_range');
    expect(ok('water', 1e308, 'l')).toBe('bad_value'); // 1e311 is not a number any more
  });
  it('reasons: unit first, then the value', () => {
    expect(ok('water', 5, 'kg')).toBe('bad_unit');
    expect(ok('weight', 5, 'ml')).toBe('bad_unit');
    expect(ok('weight', 'x', 'nope')).toBe('bad_unit');
    expect(ok('weight', 'x', 'kg')).toBe('bad_value');
    for (const v of [NaN, Infinity, -1, 0, '', null, undefined]) expect(ok('weight', v, 'kg')).toBe('bad_value');
  });
});

describe('moments', () => {
  it('Z, offsets, no seconds, fractions of a second cut off (never rounded up), a space for the T', () => {
    expect(parseMoment('2026-12-25T08:30:00Z')).toEqual({ iso: '2026-12-25T08:30:00Z', seconds: Date.parse('2026-12-25T08:30:00Z') / 1000 });
    expect(parseMoment('2026-12-25T08:30:00+02:00')?.iso).toBe('2026-12-25T06:30:00Z');
    expect(parseMoment('2026-12-25T08:30:00+0200')?.iso).toBe('2026-12-25T06:30:00Z');
    expect(parseMoment('2026-12-25T08:30:00+02')?.iso).toBe('2026-12-25T06:30:00Z');
    expect(parseMoment('2026-12-25T08:30:00-05:00')?.iso).toBe('2026-12-25T13:30:00Z');
    expect(parseMoment('2026-12-25T08:30Z')?.iso).toBe('2026-12-25T08:30:00Z');
    expect(parseMoment('2026-12-25 08:30:00+02:00')?.iso).toBe('2026-12-25T06:30:00Z');
    expect(parseMoment('2026-12-25T08:30:59.999Z')?.iso).toBe('2026-12-25T08:30:59Z');
    expect(parseMoment('2026-12-25T08:30:59.999999+02:00')?.iso).toBe('2026-12-25T06:30:59Z');
    expect(parseMoment('2026-12-25t08:30:00z')?.iso).toBe('2026-12-25T08:30:00Z');
  });
  it('Vilnius midnight in winter (+02:00) and summer (+03:00) is the evening before in UTC; the day is the database\'s business', () => {
    expect(parseMoment('2026-12-25T00:30:00+02:00')?.iso).toBe('2026-12-24T22:30:00Z');
    expect(parseMoment('2026-07-01T00:30:00+03:00')?.iso).toBe('2026-06-30T21:30:00Z');
  });
  it('a moment WITHOUT a zone is refused, and so is anything that is not an ISO moment or not a real day', () => {
    for (const s of ['2026-12-25T08:30:00', '2026-12-25 08:30', '2026-12-25', '25.12.2026 08:30', 'yesterday', '', '2026-13-01T00:00:00Z', '2026-02-30T00:00:00Z', '2026-12-25T25:00:00Z', '2026-12-25T08:30:60Z', '2026-12-25T08:30:00+25:00x', '12/25/2026, 8:30 AM', '1766651400'])
      expect(parseMoment(s)).toBeNull();
    for (const v of [null, undefined, 5, {}, []]) expect(parseMoment(v)).toBeNull();
  });
});
