/** @jest-environment node */
// "Bulvytės fri" must not become boiled potatoes: the server drops a list match that the cooking method of the name rules out.
import { resolveItems, validateAnswer } from '../../supabase/functions/photo-log/answer.ts';
import { buildCatalog, type CatalogFood } from '../../supabase/functions/photo-log/catalog.ts';
import { FRYING_WORDS, PLAIN_FRIED_WORDS, blockedByCookingMethod, words } from '../../supabase/functions/photo-log/cooking-methods.ts';
import { SYSTEM_RULES, TEXT_RULES } from '../../supabase/functions/photo-log/prompt.ts';

const food = (n: number, sourceId: string, name: string, nameEn: string | null = null): CatalogFood => ({ id: `f0000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name, nameEn, sourceId });
const RAW_POTATO = food(1, '170026', 'Bulvės, žalios', 'Potatoes, flesh and skin, raw');
const BOILED_POTATO = food(2, '170440', 'Bulvės, virtos', 'Potatoes, boiled, cooked without skin, flesh, without salt');
const RAW_BEEF = food(3, '174030', 'Jautiena, malta, žalia', 'Beef, ground, 90% lean meat / 10% fat, raw');
const COOKED_BEEF = food(4, '171793', 'Jautienos kotletas, keptas', 'Beef, ground, 90% lean meat / 10% fat, patty, cooked, pan-broiled');
const CHICKEN = food(5, '171477', 'Vištienos krūtinėlė, kepta orkaitėje', 'Chicken, broilers or fryers, breast, meat only, cooked, roasted');
const TOMATO = food(6, '170457', 'Pomidorai, žali', 'Tomatoes, red, ripe, raw, year round average');
const OIL = food(7, '171413', 'Aliejus, alyvuogių', 'Oil, olive, salad or cooking');
const FOODS = [RAW_POTATO, BOILED_POTATO, RAW_BEEF, COOKED_BEEF, CHICKEN, TOMATO, OIL];
const catalog = buildCatalog(FOODS);
const num = (f: CatalogFood) => catalog.text.split('\n').findIndex((l) => l.includes(` | ${f.name} | `)) + 1;

const ai = (name: string, f: CatalogFood | null, over: Record<string, unknown> = {}) => ({
  name, dish_name: null, prepared: 'cooked', kind: 'food', grams: 100, catalog_number: f ? num(f) : null, alternatives: [], estimate_per_100g: null, ...over,
});
const resolve = (items: unknown[]) => resolveItems(validateAnswer({ items })!.items, catalog);
const EST = { kcal: 312, protein_g: 3.4, fat_g: 15, carbs_g: 41 };

describe('the word list', () => {
  it('writes words without diacritics and in lower case, whole words only', () => {
    expect(words('Traškučiai, BULVYTĖS fri (kepintos)')).toEqual(['traskuciai', 'bulvytes', 'fri', 'kepintos']);
  });
  it('is one list with the frying words and the plain "kepta" forms', () => {
    expect(FRYING_WORDS.exact).toEqual(expect.arrayContaining(['fri', 'fried', 'chips', 'crisps']));
    expect(FRYING_WORDS.prefix).toEqual(expect.arrayContaining(['gruzd', 'kepint', 'panier', 'paniruot', 'traskuc']));
    expect(PLAIN_FRIED_WORDS).toContain('kepta');
  });
});

describe('a list food that the cooking method of the name rules out is "not found"', () => {
  it('"Burgeris su jautiena, bulvytės fri ir pomidorų padažas": the fries never get the boiled potatoes, the beef and the rest stay as they were', () => {
    // the AI wrongly gives a list number to every part
    const r = resolve([
      ai('Mėsainio bandelė', null, { estimate_per_100g: { kcal: 270, protein_g: 9, fat_g: 4, carbs_g: 49 } }),
      ai('Jautiena', COOKED_BEEF, { grams: 90 }),
      ai('Bulvytės fri', BOILED_POTATO, { grams: 150, estimate_per_100g: EST }),
      ai('Pomidorų padažas', null, { grams: 30, estimate_per_100g: { kcal: 80, protein_g: 1.2, fat_g: 0.3, carbs_g: 18 } }),
    ]);
    const by = Object.fromEntries(r.map((x) => [x.name, x]));
    expect(by['Bulvytės fri']).toMatchObject({ match: 'none', food_id: null, candidates: [], suggested_food_id: null, estimate: EST });
    expect(by['Jautiena']).toMatchObject({ match: 'matched', food_id: COOKED_BEEF.id });
    expect(by['Pomidorų padažas']).toMatchObject({ match: 'none', food_id: null });
    expect(by['Pomidorų padažas'].estimate).not.toBeNull();
    // nothing in the whole answer points at the potatoes
    expect(JSON.stringify(r)).not.toContain(BOILED_POTATO.id);
    expect(JSON.stringify(r)).not.toContain(RAW_POTATO.id);
  });

  it('also when the AI puts the boiled or raw potatoes only among the alternatives, or gives the fries no estimate', () => {
    const [a, b] = resolve([ai('Bulvytės fri', null, { alternatives: [num(BOILED_POTATO), num(RAW_POTATO)], estimate_per_100g: EST }), ai('bulvytės fri', RAW_POTATO)]);
    expect(a).toMatchObject({ match: 'none', candidates: [], estimate: EST });
    expect(b).toMatchObject({ match: 'none', estimate: null, food_id: null }); // no match and no estimate: the existing "nothing found" case
  });

  it('every frying word blocks: fri, gruzdintos, kepintos, paniruotos, traškučiai, fried, chips, crisps', () => {
    for (const name of ['Bulvytės fri', 'Gruzdintos bulvytės', 'Kepintos bulvytės', 'Paniruotos bulvytės', 'Bulvių traškučiai', 'French fried potatoes', 'Fish and chips', 'Potato crisps', 'Gruzdinta vištiena']) {
      expect(blockedByCookingMethod(name, BOILED_POTATO)).toBe(true);
      expect(blockedByCookingMethod(name, RAW_POTATO)).toBe(true);
    }
  });

  it('"kepta" blocks only a RAW list food: roasted or baked list foods still match', () => {
    expect(blockedByCookingMethod('Keptos bulvės', RAW_POTATO)).toBe(true);
    expect(blockedByCookingMethod('Keptos bulvės', BOILED_POTATO)).toBe(false);
    const [r] = resolve([ai('Vištienos krūtinėlė kepta orkaitėje', CHICKEN, { grams: 150 })]);
    expect(r).toMatchObject({ match: 'matched', food_id: CHICKEN.id });
  });

  it('a list food whose own name already says it is fried is not blocked; a pan (keptuvė) is not "kepta"', () => {
    const fries = food(9, '999001', 'Bulvytės fri', 'Potatoes, french fried');
    expect(blockedByCookingMethod('Bulvytės fri', { ...fries, state: 'cooked' })).toBe(false);
    expect(blockedByCookingMethod('Troškinys keptuvėje', RAW_POTATO)).toBe(false);
    // "Chicken, broilers or fryers" is not "fry"
    expect(blockedByCookingMethod('Bulvytės fri', { ...CHICKEN, name: 'x', nameEn: 'Chicken, broilers or fryers' })).toBe(true);
  });

  it('a food that does not depend on cooking is never blocked (oil, bread, fruit)', () => {
    expect(blockedByCookingMethod('Gruzdinta duona', OIL)).toBe(false);
    expect(blockedByCookingMethod('Bulvytės fri', TOMATO)).toBe(false);
  });
});

describe('the opposite case: the same food prepared the same way still matches', () => {
  it('"virtos bulvės" and "bulvės virtos" keep the boiled potatoes; plain "bulvės" and "žalios bulvės" keep the raw ones', () => {
    for (const name of ['virtos bulvės', 'bulvės virtos', 'Bulvės']) {
      const [r] = resolve([ai(name, BOILED_POTATO)]);
      expect(r).toMatchObject({ match: 'matched', food_id: BOILED_POTATO.id });
    }
    const [r] = resolve([ai('žalios bulvės', RAW_POTATO, { prepared: 'raw' })]);
    expect(r).toMatchObject({ match: 'matched', food_id: RAW_POTATO.id });
  });
});

describe('the prompts say the same thing', () => {
  it('both the text and the photo rules: same food AND same preparation; fried / crisps is not a boiled or raw food; then null and an estimate', () => {
    for (const rules of [TEXT_RULES, SYSTEM_RULES]) {
      expect(rules).toMatch(/SAME FOOD AND THE SAME PREPARATION/);
      expect(rules).toMatch(/"fri", "kepta", "gruzdinta", "paniruota", "traškučiai"/);
      expect(rules).toMatch(/set "catalog_number" to null and give "estimate_per_100g"/);
    }
  });
});
