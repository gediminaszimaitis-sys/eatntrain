/** @jest-environment node */
// R2 2d: the AI may name a prepared dish ("dish_name") on the parts of one dish. The server cleans it, drops a dish with a lone part and
// lets a hidden fat carry the dish name only as an optional part. An answer without "dish_name" (an older saved answer) is still accepted.
import { ANSWER_SCHEMA, TEXT_ANSWER_SCHEMA, validateAnswer, resolveItems } from '../../supabase/functions/photo-log/answer.ts';
import { buildCatalog } from '../../supabase/functions/photo-log/catalog.ts';
import { SYSTEM_RULES, TEXT_RULES, REFINE_RULES } from '../../supabase/functions/photo-log/prompt.ts';

const item = (over: Record<string, unknown> = {}) => ({ name: 'Vištiena', dish_name: null, prepared: 'cooked', kind: 'food', grams: 100, catalog_number: null, alternatives: [], estimate_per_100g: null, ...over });
const TODAY = '2026-12-23';
const catalog = buildCatalog([]);

describe('dish_name in the answer', () => {
  it('both schemas require dish_name as a string or null', () => {
    for (const s of [ANSWER_SCHEMA, TEXT_ANSWER_SCHEMA]) {
      const it = s.properties.items.items;
      expect(it.required).toContain('dish_name');
      expect(it.properties.dish_name).toEqual({ type: ['string', 'null'] });
    }
  });

  it('keeps a dish whose parts share a name (cleaned, the same on every part)', () => {
    const r = validateAnswer({ items: [item({ dish_name: ' Cezario  salotos <b> ' }), item({ name: 'Salotos', dish_name: 'cezario salotos b' }), item({ name: 'Duona' })] })!;
    expect(r.items.map((i) => i.dish)).toEqual(['Cezario salotos b', 'Cezario salotos b', null]);
  });

  it('a dish with one part is a separate food', () => {
    const r = validateAnswer({ items: [item({ dish_name: 'Sriuba' }), item({ name: 'Duona' })] })!;
    expect(r.items.map((i) => i.dish)).toEqual([null, null]);
  });

  it('a hidden fat may carry the name of a dish that stands on its own food parts (it stays optional)', () => {
    const r = validateAnswer({ items: [item({ dish_name: 'Troškinys' }), item({ name: 'Morka', dish_name: 'Troškinys' }), item({ name: 'Aliejus', kind: 'hidden_fat', dish_name: 'Troškinys' })] })!;
    expect(r.items.map((i) => i.dish)).toEqual(['Troškinys', 'Troškinys', 'Troškinys']);
    expect(resolveItems(r.items, catalog).map((i) => i.include_by_default)).toEqual([true, true, false]);
  });

  it('an empty, blank or non-text dish name is no dish; a long one is cut', () => {
    const r = validateAnswer({ items: [item({ dish_name: '   ' }), item({ dish_name: 5 }), item({ dish_name: 'x'.repeat(200) }), item({ dish_name: 'x'.repeat(200) })] })!;
    expect(r.items.map((i) => i.dish)).toEqual([null, null, 'x'.repeat(60), 'x'.repeat(60)]);
  });

  it('an old answer without dish_name is accepted and has no dish', () => {
    const { dish_name: _d, ...old } = item();
    const r = validateAnswer({ items: [old, old] })!;
    expect(r.items.map((i) => i.dish)).toEqual([null, null]);
    expect(resolveItems(r.items, catalog).map((i) => i.dish)).toEqual([null, null]);
  });

  it('for a text the parts must also share the day and the meal', () => {
    const t = (over: Record<string, unknown>) => item({ dish_name: 'Pica', day: null, meal: 'pietus', ...over });
    const same = validateAnswer({ items: [t({}), t({ name: 'Sūris' })] }, { today: TODAY })!;
    expect(same.items.map((i) => i.dish)).toEqual(['Pica', 'Pica']);
    const split = validateAnswer({ items: [t({}), t({ name: 'Sūris', meal: 'vakariene' })] }, { today: TODAY })!;
    expect(split.items.map((i) => i.dish)).toEqual([null, null]);
  });

  it('resolveItems passes the dish through', () => {
    const r = resolveItems(validateAnswer({ items: [item({ dish_name: 'Sriuba' }), item({ name: 'Morka', dish_name: 'Sriuba' })] })!.items, catalog);
    expect(r.map((i) => i.dish)).toEqual(['Sriuba', 'Sriuba']);
  });

  it('the rules for the photo, the text and a correction mention dishes', () => {
    expect(SYSTEM_RULES).toMatch(/dish_name/);
    expect(TEXT_RULES).toMatch(/dish_name/);
    expect(REFINE_RULES).toMatch(/dish_name/);
  });
});
