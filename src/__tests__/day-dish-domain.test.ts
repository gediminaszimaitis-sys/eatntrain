import { dayItems, dishKeyOf } from '@/domain/day-dish';
import { toDiaryEntry } from '@/domain/diary';
import { entry } from '@/test-utils/fake-diary';

const part = (id: string, over = {}) => entry({ id, name: `dalis ${id}`, dishId: 'D1', dishName: 'Cezario salotos', localDate: '2026-12-23', meal: 'pietus', ...over });

describe('dayItems: the parts of one dish are ONE row in Diena', () => {
  it('groups by dish id + day + meal at the place of the first part; plain entries stay plain', () => {
    const items = dayItems([part('a'), entry({ id: 'x', meal: 'pietus', localDate: '2026-12-23' }), part('b')]);
    expect(items.map((i) => i.kind)).toEqual(['dish', 'entry']);
    const dish = items[0];
    expect(dish.kind === 'dish' && dish.entries.map((e) => e.id)).toEqual(['a', 'b']);
    expect(dish.kind === 'dish' && dish.name).toBe('Cezario salotos');
  });

  it('adds up only what is known: unknown stays null, never 0, and the coverage says how many parts know it', () => {
    const [dish] = dayItems([part('a', { grams: 100, kcal: 200, protein: 20, fat: null, carbs: 4 }), part('b', { grams: 50, kcal: null, protein: 1, fat: null, carbs: null })]);
    if (dish.kind !== 'dish') throw new Error('dish');
    expect(dish.totals.grams).toEqual({ sum: 150, known: 2, total: 2 });
    expect(dish.totals.kcal).toEqual({ sum: 200, known: 1, total: 2 });
    expect(dish.totals.protein.sum).toBe(21);
    expect(dish.totals.fat).toEqual({ sum: null, known: 0, total: 2 });
    expect(dish.totals.carbs).toEqual({ sum: 4, known: 1, total: 2 });
  });

  it('the tag is the weakest of the parts', () => {
    const [a] = dayItems([part('a', { confidence: 'verified' }), part('b', { confidence: 'estimated' })]);
    expect(a.kind === 'dish' && a.totals.status).toBe('estimated');
    const [b] = dayItems([part('a', { confidence: 'verified' }), part('b', { confidence: 'unclear' })]);
    expect(b.kind === 'dish' && b.totals.status).toBe('unclear');
  });

  it('a drink part is never added to the grams: its ml is shown apart', () => {
    const [dish] = dayItems([part('a', { grams: 100 }), part('b', { basis: 'ml', grams: null, ml: 250 })]);
    if (dish.kind !== 'dish') throw new Error('dish');
    expect(dish.totals.grams).toEqual({ sum: 100, known: 1, total: 1 });
    expect(dish.totals.ml).toBe(250);
  });

  it('a part moved to another meal (or day) is a separate group; a dish left with one part is a plain entry', () => {
    const items = dayItems([part('a'), part('b', { meal: 'vakariene' })]);
    expect(items.map((i) => i.kind)).toEqual(['entry', 'entry']);
    const two = dayItems([part('a'), part('b'), part('c', { meal: 'vakariene' })]);
    expect(two.map((i) => i.kind)).toEqual(['dish', 'entry']);
    expect(dishKeyOf(part('a'))).not.toBe(dishKeyOf(part('c', { meal: 'vakariene' })));
  });

  it('two different dishes with the same name are two rows', () => {
    const items = dayItems([part('a'), part('b'), part('c', { dishId: 'D2' }), part('d', { dishId: 'D2' })]);
    expect(items.map((i) => i.kind)).toEqual(['dish', 'dish']);
  });

  it('an entry with a dish id but no name is not a dish', () => {
    expect(dayItems([part('a', { dishName: null }), part('b', { dishName: null })]).map((i) => i.kind)).toEqual(['entry', 'entry']);
  });
});

describe('the diary row carries the dish columns', () => {
  const row = { id: 'e', client_id: 'c', batch_id: null, local_date: '2026-12-23', meal: 'pietus', name: 'x', reference_food_id: null, confidence: 'unclear', note: null, grams: 10, portion_label: null, portion_count: null, kcal: null, protein_g: null, fat_g: null, carbs_g: null, fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null };
  it('reads dish_id and dish_name (both or none) and the Open Food Facts id', () => {
    expect(toDiaryEntry({ ...row, dish_id: 'D', dish_name: 'Sriuba', off_food_id: 'o1' })).toMatchObject({ dishId: 'D', dishName: 'Sriuba', offFoodId: 'o1' });
    expect(toDiaryEntry(row)).toMatchObject({ dishId: null, dishName: null, offFoodId: null });
    expect(toDiaryEntry({ ...row, dish_id: 'D', dish_name: null })).toMatchObject({ dishId: null, dishName: null });
  });
});
