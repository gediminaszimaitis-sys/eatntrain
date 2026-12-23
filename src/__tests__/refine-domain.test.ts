// "Pridėti" fast path and "Patikslinti" locking, in the domain (no React, no Supabase).
import {
  CORRECTION_MAX, canLogFast, chooseFood, cleanCorrection, fastBlockers, isLocked, linesFromResponse, logItems, manualLine, mergeRefined, pendingChoices, previousItems, rekey, settleChoice, settleChoices,
  type Line, type PhotoItem, type PhotoResponse,
} from '@/domain/photo';
import { linesFromTextResponse, mergeRefinedText, parseTextResponse, textPlace, type TextLine } from '@/domain/text-log';

const RICE_DRY = 'f0000000-0000-4000-8000-000000000001';
const RICE_COOKED = 'f0000000-0000-4000-8000-000000000002';
const EGG = 'f0000000-0000-4000-8000-000000000004';
const COLA = 'f0000000-0000-4000-8000-000000000005';
let n = 0;
const ids = () => `id-${++n}`;
const item = (over: Partial<PhotoItem> = {}): PhotoItem => ({
  key: 'i1', name: 'ryžiai', grams: 180, kind: 'food', include_by_default: true, prepared: 'cooked', match: 'matched', food_id: RICE_COOKED, food_source: 'reference', suggested_food_id: RICE_COOKED,
  candidates: [{ food_id: RICE_COOKED, name: 'Ryžiai, virti', state: 'paruoštas / virtas', source: 'reference' }], warning: null, estimate: null, ...over,
});
const choose = (over: Partial<PhotoItem> = {}) =>
  item({ match: 'choose', food_id: null, candidates: [{ food_id: RICE_COOKED, name: 'Ryžiai, virti', state: '', source: 'reference' }, { food_id: RICE_DRY, name: 'Ryžiai, sausi', state: '', source: 'reference' }], ...over });
const resp = (...items: PhotoItem[]): PhotoResponse => ({ request_id: 'r', model: 'm', items, dropped: 0 });
const lines = (...items: PhotoItem[]): Line[] => linesFromResponse(resp(...items), ids);

describe('fast Pridėti: a line that waits for a choice does not stop the meal', () => {
  it('takes a suggestion that nothing warns about, as "Įvertinta" (confirmed stays false, so never "Patikrinta")', () => {
    const [l] = lines(choose());
    const s = settleChoice(l);
    expect(s.foodId).toBe(RICE_COOKED);
    expect(s.confirmed).toBe(false);
    expect(logItems([s])[0]).toMatchObject({ referenceFoodId: RICE_COOKED, confidence: 'estimated', grams: 180 });
  });
  it('a warning (cooked dish, raw / dry product) or no suggestion: logged without a product as "Neaišku", values unknown (null)', () => {
    for (const over of [{ warning: 'state_mismatch' as const, suggested_food_id: RICE_DRY }, { suggested_food_id: null }]) {
      const [l] = lines(choose(over));
      const s = settleChoice(l);
      expect(s.foodId).toBeNull();
      expect(logItems([s])[0]).toMatchObject({ referenceFoodId: null, name: 'ryžiai', confidence: 'unclear', grams: 180, estimate: null });
    }
  });
  it('a suggested drink is never taken (its ml is typed, the AI grams are not ml)', () => {
    const cola = choose({ name: 'kola', suggested_food_id: COLA, candidates: [{ food_id: COLA, name: 'Kola', state: '', source: 'reference', unit: 'ml' }, { food_id: EGG, name: 'Kiaušinis', state: '', source: 'reference' }] });
    const [l] = lines(cola);
    expect(settleChoice(l).foodId).toBeNull();
    expect(pendingChoices([l])).toEqual({ suggested: 0, unclear: 1 });
  });
  it('lines that are settled stay as they are; counts say how many go in each way', () => {
    const ls = lines(item({ key: 'a' }), choose({ key: 'b' }), choose({ key: 'c', warning: 'state_mismatch' }));
    expect(pendingChoices(ls)).toEqual({ suggested: 1, unclear: 1 });
    const settled = settleChoices(ls);
    expect(settled[0]).toBe(ls[0]);
    expect(settled.map((l) => l.foodId)).toEqual([RICE_COOKED, RICE_COOKED, null]);
  });
  it('a removed or not included line is not touched', () => {
    const [l] = lines(choose());
    expect(settleChoices([{ ...l, removed: true }])[0].foodId).toBeNull();
    expect(settleChoices([{ ...l, removed: true }])[0].match).toBe('choose');
  });
  it('blocks only what cannot be logged: nothing to log, or grams that are not a number', () => {
    const [l] = lines(choose());
    expect(canLogFast([l])).toBe(true);
    expect(canLogFast([])).toBe(false);
    expect(canLogFast([{ ...l, removed: true }])).toBe(false);
    expect(canLogFast([{ ...l, grams: '' }])).toBe(false);
    expect(fastBlockers([{ ...l, grams: 'abc' }])).toEqual({ grams: 1, ml: 0 });
  });
  it('a drink without its ml still blocks', () => {
    const drink = { ...chooseFood(lines(item())[0], { id: COLA, name: 'Kola', basis: 'ml' }) };
    expect(canLogFast([drink])).toBe(false);
    expect(fastBlockers([drink])).toEqual({ grams: 0, ml: 1 });
  });
});

describe('Patikslinti: what is locked', () => {
  it('a line is locked when it was changed, added by hand or removed; a line the person did not touch is not', () => {
    const [a] = lines(item());
    expect(isLocked(a)).toBe(false);
    expect(isLocked({ ...a, locked: true })).toBe(true);
    expect(isLocked({ ...a, removed: true })).toBe(true);
    expect(isLocked(manualLine({ id: EGG, name: 'Kiaušinis' }, 'm1', 'c1'))).toBe(true);
    expect(isLocked(a, true)).toBe(true);
  });
  it('the correction is cleaned and limited like the function does', () => {
    expect(cleanCorrection('  tai <b>kalakutiena</b>\n')).toBe('tai b kalakutiena /b');
    expect(cleanCorrection('   ')).toBeNull();
    expect(cleanCorrection('a'.repeat(CORRECTION_MAX))).toHaveLength(CORRECTION_MAX);
    expect(cleanCorrection('a'.repeat(CORRECTION_MAX + 1))).toBeNull();
  });
  it('the previous lines show what the person sees now: typed grams, the chosen product, locked and removed', () => {
    const [a, b, c] = lines(item({ key: 'a', name: 'ryžiai' }), item({ key: 'b', name: 'vištiena', food_id: EGG, candidates: [{ food_id: EGG, name: 'Vištiena', state: '', source: 'reference' }] }), item({ key: 'c', name: 'sriuba' }));
    const prev = previousItems([{ ...a, grams: '150', locked: true }, b, { ...c, removed: true }]);
    expect(prev[0]).toEqual({ name: 'ryžiai', grams: 150, locked: true, product: 'Ryžiai, virti' });
    expect(prev[1]).toEqual({ name: 'vištiena', grams: 180, locked: false, product: 'Vištiena' });
    expect(prev[2]).toMatchObject({ name: 'sriuba', locked: true, removed: true });
  });
  it('a drink goes with its ml, a drink without ml goes without an amount', () => {
    const drink = chooseFood(lines(item())[0], { id: COLA, name: 'Kola', basis: 'ml' });
    expect(previousItems([{ ...drink, ml: '330' }])[0]).toMatchObject({ ml: 330 });
    expect(previousItems([drink])[0]).not.toHaveProperty('ml');
    expect(previousItems([drink])[0]).not.toHaveProperty('grams');
  });
});

describe('Patikslinti: the new answer replaces only the lines that were not changed', () => {
  it('keeps locked lines exactly (grams, product) and drops the others; the new lines have their own keys and ids', () => {
    const old = lines(item({ key: 'i1', name: 'ryžiai' }), item({ key: 'i2', name: 'vištiena' }), item({ key: 'i3', name: 'padažas' }));
    const edited = old.map((l) => (l.key === 'i1' ? { ...l, grams: '250', locked: true } : l.key === 'i3' ? { ...l, removed: true, locked: true } : l));
    const merged = mergeRefined(edited, resp(item({ key: 'i1', name: 'kalakutiena', grams: 120 })), ids, 'r1_');
    expect(merged.map((l) => l.name)).toEqual(['ryžiai', 'padažas', 'kalakutiena']);
    expect(merged[0].grams).toBe('250'); // the hand-edited line is as it was
    expect(merged[1].removed).toBe(true); // a removed line stays removed
    expect(merged[2].key).toBe('r1_i1');
    expect(new Set(merged.map((l) => l.key)).size).toBe(3);
    expect(new Set(merged.map((l) => l.clientId)).size).toBe(3);
  });
  it('a line added by hand stays', () => {
    const old = [...lines(item()), manualLine({ id: EGG, name: 'Kiaušinis' }, 'm1', 'c1')];
    expect(mergeRefined(old, resp(item({ name: 'naujas' })), ids, 'r1_').map((l) => l.name)).toEqual(['Kiaušinis', 'naujas']);
  });
  it('an empty new answer leaves only the locked lines', () => {
    const old = lines(item({ key: 'i1' }), item({ key: 'i2' }));
    expect(mergeRefined([{ ...old[0], locked: true }, old[1]], resp(), ids, 'r1_')).toHaveLength(1);
  });
  it('rekey prefixes item keys and suggestion keys', () => {
    const r = rekey({ ...resp(item()), suggestions: { i1: { day: null, meal: null } } }, 'r2_');
    expect(r.items[0].key).toBe('r2_i1');
    expect(Object.keys(r.suggestions)).toEqual(['r2_i1']);
  });
});

describe('Patikslinti for a text: groups the person changed keep their day and meal', () => {
  const TODAY = '2026-12-23';
  const t = (over: Record<string, unknown> = {}) => ({ ...item(), day: null, meal: null, ...over });
  const tresp = (...items: unknown[]) => parseTextResponse({ request_id: 'r', model: 'm', mode: 'text', today: TODAY, dropped: 0, items })!;
  const tlines = (...items: unknown[]): TextLine[] => linesFromTextResponse(tresp(...items), ids);

  it('lines of a group whose day or meal was changed are kept; the other groups get the new suggestions', () => {
    const old = tlines(t({ key: 'a', name: 'a', day: '2026-12-22', meal: 'pusryciai' }), t({ key: 'b', name: 'b', day: '2026-12-22', meal: 'pietus' }));
    const overrides = { '2026-12-22|pusryciai': { meal: 'vakariene' as const } };
    const merged = mergeRefinedText(old, overrides, tresp(t({ key: 'a', name: 'b2', day: '2026-12-21', meal: 'pietus' })), ids, 'r1_');
    expect(merged.map((l) => l.name)).toEqual(['a', 'b2']); // a (changed group) stays, b is replaced
    expect(merged[1]).toMatchObject({ day: '2026-12-21', meal: 'pietus' }); // the new suggestion for a group the person did not change
    expect(merged[0]).toMatchObject({ day: '2026-12-22', meal: 'pusryciai' }); // the kept line keeps its group (the override still applies)
  });
  it('the previous lines carry the day and meal the person sees (their change wins)', () => {
    const old = tlines(t({ key: 'a', day: '2026-12-22', meal: 'pusryciai' }), t({ key: 'b', name: 'b', day: null, meal: null }));
    const overrides = { '2026-12-22|pusryciai': { day: '2026-12-20' } };
    const prev = previousItems(old, { forced: (l) => overrides[`${(l as TextLine).day ?? '-'}|${(l as TextLine).meal ?? '-'}` as keyof typeof overrides] !== undefined, place: textPlace(overrides) });
    expect(prev[0]).toMatchObject({ locked: true, day: '2026-12-20', meal: 'pusryciai' });
    expect(prev[1]).toMatchObject({ locked: false });
    expect(prev[1]).not.toHaveProperty('day');
  });
});
