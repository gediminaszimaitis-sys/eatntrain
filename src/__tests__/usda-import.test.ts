import { convertUsdaFood } from '../domain/usda-import';

describe('convertUsdaFood: energy', () => {
  it('prefers the kcal field, then Atwater Specific, then Atwater General', () => {
    expect(convertUsdaFood({ 1008: 100, 2048: 90, 2047: 80, 1005: 0 }).fields.kcal).toBe(1008);
    expect(convertUsdaFood({ 2048: 90, 2047: 80, 1005: 0 }).values.kcal).toBe(90);
    expect(convertUsdaFood({ 2047: 80, 1005: 0 }).fields.kcal).toBe(2047);
  });
  it('never turns kJ into kcal: without a kcal field the energy is unknown (null, not 0)', () => {
    const c = convertUsdaFood({ 1062: 418, 1005: 0 });
    expect(c.values.kcal).toBeNull();
    expect(c.fields.kcal).toBeNull();
  });
});

describe('convertUsdaFood: carbohydrates without fibre (EU label style)', () => {
  it('subtracts fibre from "by difference"', () => {
    const c = convertUsdaFood({ 1005: 68.7, 1079: 10.4 });
    expect(c.values.carbs).toBe(58.3);
    expect(c.values.fiber).toBe(10.4);
    expect(c.carbsByDifference).toBe(68.7);
    expect(c.issues).toEqual([]);
  });
  it('a small negative result (up to 0.5 g) is rounding and becomes 0', () => {
    expect(convertUsdaFood({ 1005: 1.0, 1079: 1.4 }).values.carbs).toBe(0);
    expect(convertUsdaFood({ 1005: -0.428 }).values.carbs).toBe(0);
  });
  it('a larger mismatch is not hidden: carbs stay null and the issue is listed', () => {
    const c = convertUsdaFood({ 1005: 2, 1079: 5 });
    expect(c.values.carbs).toBeNull();
    expect(c.issues.join()).toMatch(/viršija/);
    expect(convertUsdaFood({ 1005: -0.6 }).issues.length).toBe(1);
  });
  it('by difference = 0 means 0 even when fibre is unknown', () => {
    const c = convertUsdaFood({ 1005: 0 });
    expect(c.values.carbs).toBe(0);
    expect(c.values.fiber).toBeNull();
    expect(c.issues).toEqual([]);
  });
  it('another by-difference value with unknown fibre cannot be converted: null and an issue', () => {
    const c = convertUsdaFood({ 1005: 4.9 });
    expect(c.values.carbs).toBeNull();
    expect(c.issues.length).toBe(1);
  });
  it('unknown by-difference stays null; "by summation" alone is reported, not guessed', () => {
    expect(convertUsdaFood({}).values.carbs).toBeNull();
    const c = convertUsdaFood({ 1050: 12 });
    expect(c.values.carbs).toBeNull();
    expect(c.issues.length).toBe(1);
  });
  it('does not subtract with binary noise (0.3 - 0.1 is 0.2)', () => {
    expect(convertUsdaFood({ 1005: 0.3, 1079: 0.1 }).values.carbs).toBe(0.2);
  });
});

describe('convertUsdaFood: salt, sugar, fat fallbacks', () => {
  it('salt g = sodium mg * 2.5 / 1000; unknown sodium stays null, zero sodium is 0', () => {
    expect(convertUsdaFood({ 1093: 400, 1005: 0 }).values.salt).toBe(1);
    expect(convertUsdaFood({ 1093: 0, 1005: 0 }).values.salt).toBe(0);
    expect(convertUsdaFood({ 1005: 0 }).values.salt).toBeNull();
    expect(convertUsdaFood({ 1093: 1, 1005: 0 }).values.salt).toBe(0.003); // 0.0025 rounded to 3 places
  });
  it('uses the fallback fields for fat, fibre and sugar and says which', () => {
    const c = convertUsdaFood({ 1085: 5, 2033: 2, 1063: 3, 1005: 10 });
    expect(c.fields).toEqual({ kcal: null, fat: 1085, fiber: 2033, sugar: 1063 });
    expect(c.values).toMatchObject({ fat: 5, fiber: 2, sugar: 3, carbs: 8 });
  });
  it('a known 0 stays 0, never null', () => {
    const c = convertUsdaFood({ 1003: 0, 1004: 0, 1258: 0, 1005: 0, 1079: 0, 2000: 0 });
    expect(c.values).toMatchObject({ protein: 0, fat: 0, satFat: 0, carbs: 0, fiber: 0, sugar: 0 });
  });
});

describe('convertUsdaFood: database rules are reported, not repaired', () => {
  it('reports sugar above carbs + 0.5 without changing the value', () => {
    const c = convertUsdaFood({ 1005: 10, 1079: 4, 2000: 7 }); // carbs 6, sugar 7
    expect(c.values.sugar).toBe(7);
    expect(c.values.carbs).toBe(6);
    expect(c.issues.join()).toMatch(/Cukrus/);
  });
  it('accepts sugar up to carbs + 0.5', () => {
    expect(convertUsdaFood({ 1005: 10, 1079: 4, 2000: 6.5 }).issues).toEqual([]);
  });
  it('reports saturated fat above fat and a macro sum above 100.5 g', () => {
    expect(convertUsdaFood({ 1004: 5, 1258: 6, 1005: 0 }).issues.join()).toMatch(/Sočiosios/);
    expect(convertUsdaFood({ 1003: 50, 1004: 50, 1005: 5, 1079: 0 }).issues.join()).toMatch(/viršija 100,5/);
  });
});

describe('data/usda files', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require('node:path') as typeof import('node:path');
  const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'usda', f), 'utf8').trim().split('\n').slice(1);

  it('foods.csv holds exactly the selected foods, each once, with a source and a version', () => {
    const selected = read('selection.csv').map((l) => l.split(';')[0]);
    const built = read('foods.csv').map((l) => l.split(';'));
    expect(new Set(selected).size).toBe(selected.length);
    expect(built.map((r) => r[0])).toEqual(selected);
    for (const r of built) {
      expect(['Foundation', 'SR Legacy']).toContain(r[1]);
      expect(r[2]).toMatch(/^\d{4}-\d{2}(-\d{2})?$/);
    }
  });
  it('the big USDA files are not in git', () => {
    expect(fs.readdirSync(path.join(__dirname, '..', '..', 'data', 'usda')).sort()).toEqual(['foods.csv', 'selection.csv']);
  });
});
