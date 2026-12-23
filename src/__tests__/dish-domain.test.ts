import { blocks, dishMarks, dishNamesOk, dishTotals, renameDish, validDishName, worstStatus } from '@/domain/dish';
import { adoptDishes, dishName, linesFromResponse, lineStatus, mergeRefined, parsePhotoResponse, type Line, type PhotoItem, type PhotoResponse } from '@/domain/photo';
import { linesFromTextResponse, mergeRefinedText, parseTextResponse, planLogs } from '@/domain/text-log';
import { toReferenceFood } from '@/domain/reference-food';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const food = (id: string, kcal: number | null) =>
  toReferenceFood({ id, source: 'usda', name: id, kcal_per100: kcal, protein_g_per100: 10, fat_g_per100: 5, carbs_g_per100: 20, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, doubtful: false, note: null, source_version: 'x' });
const foods = { [A]: food(A, 100), [B]: food(B, null) };
const ids = () => { let n = 0; return () => `id-${++n}`; };
const item = (key: string, over: Partial<PhotoItem> = {}): PhotoItem => ({
  key, name: key, grams: 100, kind: 'food', include_by_default: true, prepared: 'cooked', match: 'matched', food_id: A, food_source: 'reference', suggested_food_id: A,
  candidates: [{ food_id: A, name: 'A', state: '', source: 'reference' }], warning: null, estimate: null, dish: null, ...over,
});
const resp = (items: PhotoItem[]): PhotoResponse => ({ request_id: 'r', model: 'm', items, dropped: 0 });
const salad = () => linesFromResponse(resp([item('a', { dish: 'Cezario salotos' }), item('b', { dish: 'Cezario salotos', grams: 50 }), item('c')]), ids());

describe('parsing a dish', () => {
  it('reads dish names, cleans them, and an answer without a dish (older saved answer) has none', () => {
    const raw = { request_id: 'r', model: 'm', dropped: 0, items: [{ ...item('a'), dish: ' Sriuba <b> ' }, { ...item('b') }] };
    delete (raw.items[1] as Record<string, unknown>).dish;
    const p = parsePhotoResponse(raw)!;
    expect(p.items.map((i) => i.dish)).toEqual(['Sriuba b', null]);
    expect(dishName(5)).toBeNull();
    expect(dishName('x'.repeat(100))).toHaveLength(60);
  });
});

describe('lines of a dish', () => {
  it('parts of one dish share a key, a name and ONE dish id; a separate food has none', () => {
    const [a, b, c] = salad();
    expect(a.dishKey).toBe(b.dishKey);
    expect(a.dishId).toBe(b.dishId);
    expect(a.dishId).toBeTruthy();
    expect(c.dishKey).toBeNull();
    expect(c.dishId).toBeNull();
  });

  it('blocks: a dish comes together at its first part; one shown part is a plain line', () => {
    const lines = linesFromResponse(resp([item('x'), item('a', { dish: 'D' }), item('y'), item('b', { dish: 'D' })]), ids());
    const bl = blocks(lines);
    expect(bl.map((b) => (b.kind === 'dish' ? `dish:${b.lines.map((l) => l.key)}` : b.line.key))).toEqual(['x', 'dish:a,b', 'y']);
    expect(blocks(lines.filter((l) => l.key !== 'b')).every((b) => b.kind === 'line')).toBe(true);
  });

  it('renaming changes the name on every part', () => {
    const lines = salad();
    const r = renameDish(lines, lines[0].dishKey!, 'Mano salotos');
    expect(r.map((l) => l.dishName)).toEqual(['Mano salotos', 'Mano salotos', null]);
    expect(validDishName('  ')).toBe(false);
    expect(validDishName('x'.repeat(61))).toBe(false);
    expect(dishNamesOk(r)).toBe(true);
    expect(dishNamesOk(renameDish(lines, lines[0].dishKey!, ' '))).toBe(false);
  });
});

describe('dish totals', () => {
  it('sums weight, kcal and macros of the parts that are logged', () => {
    const t = dishTotals(salad().slice(0, 2), foods, lineStatus);
    expect(t.grams).toEqual({ sum: 150, known: 2, total: 2 });
    expect(t.kcal.sum).toBe(150); // 100 g + 50 g of 100 kcal per 100 g
    expect(t.protein.sum).toBe(15);
    expect(t.parts).toBe(2);
  });

  it('an unknown value stays unknown (never 0) and says how many parts know it', () => {
    const lines = linesFromResponse(resp([item('a', { dish: 'D' }), item('b', { dish: 'D', food_id: B, candidates: [{ food_id: B, name: 'B', state: '', source: 'reference' }] })]), ids());
    const t = dishTotals(lines, foods, lineStatus);
    expect(t.kcal).toEqual({ sum: 100, known: 1, total: 2 });
    expect(t.protein.known).toBe(2);
    const none = dishTotals(lines.slice(1), foods, lineStatus);
    expect(none.kcal.sum).toBeNull();
  });

  it('a part with no typed grams is not counted as 0 in the weight', () => {
    const lines = salad().slice(0, 2).map((l, i) => (i === 1 ? { ...l, grams: '' } : l));
    const t = dishTotals(lines, foods, lineStatus);
    expect(t.grams).toEqual({ sum: 100, known: 1, total: 2 });
  });

  it('a drink part is shown apart in ml, never added to the grams', () => {
    const lines = salad().slice(0, 2).map((l, i) => (i === 1 ? { ...l, foodUnit: 'ml' as const, ml: '200' } : l));
    const t = dishTotals(lines, foods, lineStatus);
    expect(t.grams.sum).toBe(100);
    expect(t.ml).toBe(200);
  });

  it('a removed or not included part is not in the sums', () => {
    const lines = salad().slice(0, 2).map((l, i) => (i === 1 ? { ...l, removed: true } : l));
    expect(dishTotals(lines, foods, lineStatus).parts).toBe(1);
  });

  it('the confidence is the worst of the parts', () => {
    expect(worstStatus(['verified', 'estimated', 'verified'])).toBe('estimated');
    expect(worstStatus(['verified', 'unclear'])).toBe('unclear');
    expect(worstStatus(['verified', 'verified'])).toBe('verified');
    expect(worstStatus([])).toBe('unclear');
    const lines = salad().slice(0, 2);
    expect(dishTotals(lines, foods, lineStatus).status).toBe('estimated');
    const noProduct = lines.map((l, i) => (i === 0 ? { ...l, foodId: null, match: 'none' as const } : l));
    expect(dishTotals(noProduct, foods, lineStatus).status).toBe('unclear');
  });
});

describe('dish marks for logging', () => {
  it('every part of a dish gets the same dish id and the card name; a separate food gets none', () => {
    const lines = renameDish(salad(), 'd:cezario salotos', 'Mano salotos');
    const m = dishMarks(lines);
    expect([...m.values()].map((x) => x.dishName)).toEqual(['Mano salotos', 'Mano salotos']);
    expect(new Set([...m.values()].map((x) => x.dishId)).size).toBe(1);
    expect(m.has(lines[2].clientId)).toBe(false);
  });

  it('a dish with one part left in this log is logged as a plain food', () => {
    const lines = salad().map((l) => (l.key === 'b' ? { ...l, removed: true } : l));
    expect(dishMarks(lines).size).toBe(0);
  });

  it('the dish id does not change between two calls (a retry sends the same id)', () => {
    const lines = salad();
    expect([...dishMarks(lines).values()][0].dishId).toBe([...dishMarks(lines).values()][0].dishId);
    expect(lines[0].dishId).toBe([...dishMarks(lines).values()][0].dishId);
  });
});

describe('a correction keeps the dish', () => {
  it('a new part of a dish that a kept line belongs to joins it (same id), a new dish gets its own', () => {
    const kept: Line[] = salad().slice(0, 1).map((l) => ({ ...l, locked: true }));
    const fresh = linesFromResponse(resp([item('n1', { dish: 'Cezario salotos' }), item('n2', { dish: 'Kita' }), item('n3', { dish: 'Kita' })]), () => 'new');
    const out = adoptDishes(kept, fresh);
    expect(out[0].dishId).toBe(kept[0].dishId);
    expect(out[1].dishId).toBe('new');
    const merged = mergeRefined(kept, resp([item('n1', { dish: 'Cezario salotos' })]), ids(), 'r1_');
    expect(merged.map((l) => l.dishId)).toEqual([kept[0].dishId, kept[0].dishId]);
  });
});

describe('a dish in a text', () => {
  const text = (items: (PhotoItem & { day?: string | null; meal?: string | null })[]) =>
    parseTextResponse({ request_id: 'r', model: 'm', mode: 'text', today: '2026-12-23', dropped: 0, items })!;
  it('the same dish on another day or meal is another dish; planned logs carry the marks per log', () => {
    const r = text([
      { ...item('a', { dish: 'Pica' }), day: '2026-12-22', meal: 'pietus' },
      { ...item('b', { dish: 'Pica' }), day: '2026-12-22', meal: 'pietus' },
      { ...item('c', { dish: 'Pica' }), day: '2026-12-23', meal: 'pietus' },
      { ...item('d', { dish: 'Pica' }), day: '2026-12-23', meal: 'pietus' },
    ]);
    const lines = linesFromTextResponse(r, ids());
    expect(new Set(lines.map((l) => l.dishId)).size).toBe(2);
    const plans = planLogs(lines, {}, { day: '2026-12-23', meal: 'pietus' });
    expect(plans).toHaveLength(2);
    const marks = plans.map((p) => new Set([...dishMarks(p.lines).values()].map((m) => m.dishId)).size);
    expect(marks).toEqual([1, 1]);
  });

  it('a refined text keeps a dish of a kept group', () => {
    const r = text([
      { ...item('a', { dish: 'Pica' }), day: null, meal: 'pietus' },
      { ...item('b', { dish: 'Pica' }), day: null, meal: 'pietus' },
    ]);
    const lines = linesFromTextResponse(r, ids()).map((l, i) => (i === 0 ? { ...l, locked: true } : l));
    const again = text([{ ...item('b', { dish: 'Pica' }), day: null, meal: 'pietus' }]);
    const merged = mergeRefinedText(lines, {}, again, ids(), 'r1_');
    expect(merged.length).toBe(2);
    expect(new Set(merged.map((l) => l.dishId)).size).toBe(1);
    expect(merged[1].dishId).toBe(lines[0].dishId);
  });
});
