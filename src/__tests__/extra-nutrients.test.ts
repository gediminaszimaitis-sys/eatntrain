import fs from 'node:fs';
import path from 'node:path';

import { EXTRA_NUTRIENT_LIMITS, isValidExtraNutrients } from '@/domain/extra-nutrients';

describe('extra nutrients', () => {
  it('has the same list and limits as the database', () => {
    const sql = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/20261218090000_food_model.sql'), 'utf8');
    const literal = /create function public\.extra_nutrient_limits\(\)[\s\S]*?select '(\{[\s\S]*?\})'::jsonb/.exec(sql);
    expect(literal).not.toBeNull();
    expect(JSON.parse(literal![1])).toEqual(EXTRA_NUTRIENT_LIMITS);
  });

  it('accepts known keys with numbers from 0 to the limit and null for unknown', () => {
    expect(isValidExtraNutrients({})).toBe(true);
    expect(isValidExtraNutrients({ vitamin_c_mg: 50, iron_mg: 0, calcium_mg: null })).toBe(true);
    expect(isValidExtraNutrients({ vitamin_c_mg: 3000 })).toBe(true);
  });

  it.each([
    [{ nezinomas: 1 }],
    [{ vitamin_c: 5 }],
    [{ vitamin_c_mg: -1 }],
    [{ vitamin_c_mg: 3001 }],
    [{ vitamin_c_mg: '5' }],
    [{ vitamin_c_mg: NaN }],
    [[]],
    [null],
    ['x'],
  ])('refuses %j', (value) => {
    expect(isValidExtraNutrients(value)).toBe(false);
  });

  it('every limit is a positive number and every key names its unit', () => {
    for (const [key, limit] of Object.entries(EXTRA_NUTRIENT_LIMITS)) {
      expect(limit).toBeGreaterThan(0);
      expect(key).toMatch(/_(mg|ug|g)$/);
    }
  });
});
