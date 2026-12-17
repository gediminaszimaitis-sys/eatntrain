import { UNKNOWN_VALUES, type NutrientValues } from '@/domain/entry-totals';
import { recipeNutrition } from '@/domain/recipe';

const v = (p: Partial<NutrientValues>): NutrientValues => ({ ...UNKNOWN_VALUES, ...p });

describe('recipeNutrition', () => {
  const flour = { grams: 200, per100: v({ kcal: 364, protein_g: 10, fat_g: 1, carbs_g: 76 }) };
  const milk = { grams: 400, per100: v({ kcal: 46, protein_g: 3.4, fat_g: 1.5, carbs_g: 4.8 }) };

  it('adds the ingredients and divides by servings and final weight', () => {
    const r = recipeNutrition([flour, milk], 4, 500);
    expect(r.total.kcal).toBe(912); // 728 + 184
    expect(r.total.protein_g).toBe(33.6); // 20 + 13.6
    expect(r.perServing.kcal).toBe(228);
    expect(r.per100?.kcal).toBe(182.4);
    expect(r.coverage.kcal).toEqual({ known: 2, of: 2 });
  });

  it('one ingredient that does not know a value makes it unknown, not smaller', () => {
    const mystery = { grams: 50, per100: v({ kcal: 100 }) }; // knows kcal only
    const r = recipeNutrition([flour, mystery], 2, 250);
    expect(r.total.kcal).toBe(778);
    expect(r.total.protein_g).toBeNull();
    expect(r.perServing.protein_g).toBeNull();
    expect(r.per100?.protein_g).toBeNull();
    expect(r.coverage.protein_g).toEqual({ known: 1, of: 2 });
  });

  it('keeps a real 0', () => {
    const water = { grams: 500, per100: v({ kcal: 0, sugar_g: 0 }) };
    const r = recipeNutrition([water], 1, 500);
    expect(r.total.kcal).toBe(0);
    expect(r.total.sugar_g).toBe(0);
  });

  it('without a final weight there are no values per 100 g, but there are per serving', () => {
    const r = recipeNutrition([flour, milk], 2, null);
    expect(r.per100).toBeNull();
    expect(r.perServing.kcal).toBe(456);
  });

  it('ignores deleted ingredients and handles an empty recipe', () => {
    expect(recipeNutrition([flour, { ...milk, deleted: true }], 1, 200).total.kcal).toBe(728);
    const empty = recipeNutrition([], 1, 100);
    expect(empty.total.kcal).toBeNull();
    expect(empty.coverage.kcal).toEqual({ known: 0, of: 0 });
  });
});
