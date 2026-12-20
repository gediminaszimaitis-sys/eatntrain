import {
  applyFraction, typeGrams, withFraction, activeLines, blockers, canLog, chooseFood, hiddenFatLines, lineGrams, lineStatus, lineValues, linesFromResponse, logItems, manualLine, mealSums, parseGrams, parsePhotoResponse,
  readiness, type Line, type PhotoItem, type PhotoResponse,
} from '@/domain/photo';
import { toReferenceFood } from '@/domain/reference-food';

const RICE_DRY = 'f0000000-0000-4000-8000-000000000001';
const RICE_COOKED = 'f0000000-0000-4000-8000-000000000002';
const OIL = 'f0000000-0000-4000-8000-000000000003';
const food = (id: string, name: string, kcal: number | null) =>
  toReferenceFood({ id, source: 'usda', name, kcal_per100: kcal, protein_g_per100: 2, fat_g_per100: null, carbs_g_per100: 28, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, note: null, doubtful: false, source_version: 'x' });
const FOODS = { [RICE_DRY]: food(RICE_DRY, 'Ryžiai, sausi', 365), [RICE_COOKED]: food(RICE_COOKED, 'Ryžiai, virti', 130), [OIL]: food(OIL, 'Aliejus', 884) };

const item = (over: Partial<PhotoItem> = {}): PhotoItem => ({
  key: 'i1', name: 'ryžiai', grams: 180, kind: 'food', include_by_default: true, prepared: 'cooked', match: 'matched', food_id: RICE_COOKED, food_source: 'reference', suggested_food_id: RICE_COOKED,
  candidates: [{ food_id: RICE_COOKED, name: 'Ryžiai, virti', state: 'paruoštas / virtas', source: 'reference' }], warning: null, estimate: null, ...over,
});
let n = 0;
const ids = () => `id-${++n}`;
const lines = (...items: PhotoItem[]): Line[] => linesFromResponse({ request_id: 'r', model: 'm', items, dropped: 0 }, ids);

describe('the function answer is checked again in the app', () => {
  it('drops what does not fit and never invents a match', () => {
    const r = parsePhotoResponse({
      request_id: 'r', model: 'm', dropped: 1,
      items: [
        item(),
        { ...item({ key: 'i2' }), grams: -5 }, // bad grams
        { ...item({ key: 'i3' }), name: '' }, // no name
        'junk',
        item({ key: 'i4', match: 'matched', food_id: 'not-in-candidates' }), // matched to something that is not offered: nothing is chosen
        item({ key: 'i5', match: 'choose', candidates: [], food_id: null }), // nothing to choose from
        item({ key: 'i6', match: 'matched', estimate: { kcal: 100, protein_g: 1, fat_g: 1, carbs_g: 1 } }), // a guess is only for "none"
        item({ key: 'i7', kind: 'hidden_fat', include_by_default: true }), // hidden fat is never on by default
      ],
    })!;
    expect(r.items.map((i) => i.key)).toEqual(['i1', 'i4', 'i5', 'i6', 'i7']);
    expect(r.dropped).toBe(4);
    expect(r.items[1]).toMatchObject({ match: 'choose', food_id: null });
    expect(r.items[2]).toMatchObject({ match: 'none' });
    expect(r.items[3].estimate).toBeNull();
    expect(r.items[4].include_by_default).toBe(false);
    expect(parsePhotoResponse(null)).toBeNull();
    expect(parsePhotoResponse({ items: 'x' })).toBeNull();
  });
});

describe('review lines', () => {
  it('start from the AI answer, keep the first gram estimate, and nothing is "Patikrinta" at first', () => {
    const [l] = lines(item());
    expect(l).toMatchObject({ foodId: RICE_COOKED, grams: '180', aiGrams: 180, included: true, confirmed: false, weighed: false });
    expect(lineStatus(l)).toBe('estimated');
  });
  it('"Patikrinta" needs the product confirmed, "Pasvėriau" and the typed grams: nothing less', () => {
    let [l] = lines(item());
    l = { ...l, weighed: true };
    expect(lineStatus(l)).toBe('estimated'); // no grams typed
    l = { ...l, weighedGrams: '175' };
    expect(lineStatus(l)).toBe('estimated'); // product not confirmed
    l = { ...l, confirmed: true };
    expect(lineStatus(l)).toBe('verified');
    expect(lineGrams(l)).toBe(175);
    expect(lineStatus({ ...l, weighed: false })).toBe('estimated');
    expect(lineStatus({ ...l, weighedGrams: '0' })).toBe('estimated');
    expect(lineStatus({ ...l, foodId: null })).toBe('unclear');
  });
  it('changing grams by eye keeps "Įvertinta" and the first AI estimate', () => {
    let [l] = lines(item());
    l = { ...l, grams: '210', confirmed: true };
    expect(lineStatus(l)).toBe('estimated');
    expect(l.aiGrams).toBe(180);
    expect(lineGrams(l)).toBe(210);
  });
  it('a "choose" line has no product and cannot be logged until one is picked; picking drops the warning and the old values', () => {
    const [l] = lines(item({ match: 'choose', food_id: null, warning: 'state_mismatch', candidates: [{ food_id: RICE_DRY, name: 'Ryžiai, sausi', state: 'žalias / sausas', source: 'reference' }], estimate: { kcal: 1, protein_g: 1, fat_g: 1, carbs_g: 1 } }));
    expect(l.foodId).toBeNull();
    expect(readiness(l)).toBe('needs_choice');
    expect(canLog([l])).toBe(false);
    expect(blockers([l])).toEqual({ choice: 1, grams: 0, ml: 0 });
    const picked = chooseFood(l, { id: RICE_COOKED, name: 'Ryžiai, virti' });
    expect(picked).toMatchObject({ foodId: RICE_COOKED, confirmed: true, warning: null, estimate: null });
    expect(canLog([picked])).toBe(true);
    // removing the line also unblocks the meal
    expect(canLog([{ ...l, removed: true }])).toBe(false); // nothing left to log
    expect(canLog([{ ...l, removed: true }, ...lines(item({ key: 'i2' }))])).toBe(true);
  });
  it('another product: the weighing of the old one is not carried over', () => {
    let [l] = lines(item());
    l = { ...l, confirmed: true, weighed: true, weighedGrams: '175' };
    const other = chooseFood(l, { id: OIL, name: 'Aliejus' });
    expect(other).toMatchObject({ weighed: false, weighedGrams: '' });
    expect(lineStatus(other)).toBe('estimated');
    expect(chooseFood(l, { id: RICE_COOKED, name: 'Ryžiai, virti' }).weighed).toBe(true); // the same product again: nothing changes
  });
  it('a line with no product is "Neaišku", logs with the AI guess, and may be logged', () => {
    const est = { kcal: 200, protein_g: 5, fat_g: 10, carbs_g: 20 };
    const [l] = lines(item({ name: 'padažas', grams: 50, match: 'none', food_id: null, candidates: [], estimate: est }));
    expect(lineStatus(l)).toBe('unclear');
    expect(readiness(l)).toBe('ok');
    expect(lineValues(l, null)).toMatchObject({ kcal: 100, fromGuess: true });
    expect(logItems([l])[0]).toMatchObject({ referenceFoodId: null, name: 'padažas', grams: 50, confidence: 'unclear', aiGramsEstimate: 50, estimate: est });
  });
  it('hidden fats are separate, not counted, and counted after "Pridėti"', () => {
    const all = lines(item(), item({ key: 'i2', name: 'aliejus', kind: 'hidden_fat', include_by_default: false, grams: 10, food_id: OIL, candidates: [{ food_id: OIL, name: 'Aliejus', state: '', source: 'reference' }] }));
    expect(activeLines(all)).toHaveLength(1);
    expect(hiddenFatLines(all)).toHaveLength(1);
    expect(mealSums(all, FOODS).kcal.sum).toBeCloseTo(234);
    const added = all.map((l) => (l.kind === 'hidden_fat' ? { ...l, included: true } : l));
    expect(hiddenFatLines(added)).toHaveLength(0);
    expect(mealSums(added, FOODS).kcal.sum).toBeCloseTo(234 + 88.4);
  });
  it('the values come from the product table; unknown stays unknown and the sum says how much is known', () => {
    const all = lines(item(), item({ key: 'i2', grams: 100, food_id: OIL, candidates: [{ food_id: OIL, name: 'Aliejus', state: '', source: 'reference' }] }));
    const foods = { ...FOODS, [OIL]: food(OIL, 'Aliejus', null) };
    const s = mealSums(all, foods);
    expect(s.kcal).toMatchObject({ sum: expect.closeTo(234), known: 1, total: 2 });
    expect(s.fat).toMatchObject({ sum: null, known: 0, total: 2 }); // fat is unknown for both: null, not 0
    expect(lineValues(all[0], null).kcal).toBeNull(); // product not loaded yet
  });
  it('grams must be a real amount', () => {
    expect(parseGrams('150,5')).toBe(150.5);
    for (const bad of ['', '0', '-3', 'abc', '5001', '1e3']) expect(parseGrams(bad)).toBeNull();
    const [l] = lines(item());
    expect(readiness({ ...l, grams: '' })).toBe('needs_grams');
    expect(() => logItems([{ ...l, grams: '' }])).toThrow();
  });
  it('a product added by hand has no AI estimate and needs grams', () => {
    const l = manualLine({ id: OIL, name: 'Aliejus' }, 'm1', 'cid');
    expect(l).toMatchObject({ origin: 'manual', aiGrams: null, confirmed: true });
    expect(readiness(l)).toBe('needs_grams');
    expect(logItems([{ ...l, grams: '12' }])[0]).toMatchObject({ referenceFoodId: OIL, grams: 12, aiGramsEstimate: null, confidence: 'estimated' });
  });
  it('log items carry the AI gram estimate and the right confidence, in one list', () => {
    const [a] = lines(item());
    const b = { ...lines(item({ key: 'i2', grams: 30 }))[0], grams: '35', confirmed: true, weighed: true, weighedGrams: '33' };
    const out = logItems([a, b]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ confidence: 'estimated', aiGramsEstimate: 180, grams: 180 });
    expect(out[1]).toMatchObject({ confidence: 'verified', aiGramsEstimate: 30, grams: 33 });
    expect(new Set(out.map((o) => o.clientId)).size).toBe(2);
  });
});

export type { PhotoResponse };

describe('states of the candidates', () => {
  it('the two state words are the ones the server writes', () => {
    const catalog = require('fs').readFileSync('supabase/functions/photo-log/catalog.ts', 'utf8') as string;
    expect(catalog).toContain(`'${require('../domain/photo').STATE_RAW}'`);
    expect(catalog).toContain(`'${require('../domain/photo').STATE_COOKED}'`);
  });
});

describe('"Kiek suvalgiau" (share of the photographed meal)', () => {
  const grams = (ls: Line[]) => ls.map((l) => l.grams);
  const mixed = () => [
    ...lines(item({ key: 'a', grams: 240 }), item({ key: 'b', grams: 130, name: 'mėsa' })),
    ...lines(item({ key: 'oil', grams: 10, kind: 'hidden_fat', include_by_default: false, name: 'aliejus' })),
    manualLine({ id: OIL, name: 'Aliejus' }, 'm1', 'cid-m1'),
  ];

  it('works from the whole portion, so pressing the same share again changes nothing', () => {
    let ls = mixed();
    ls = applyFraction(ls, 0.5);
    expect(grams(ls)).toEqual(['120', '65', '5', '']);
    const again = applyFraction(ls, 0.5);
    expect(grams(again)).toEqual(grams(ls));
    expect(grams(applyFraction(applyFraction(ls, 0.75), 1))).toEqual(['240', '130', '10', '']); // back to "Viskas" is exact
  });

  it('typed grams are what was eaten: 120 g at 1/2 means a 240 g portion; "Viskas" gives 240 and 1/4 gives 60', () => {
    let [l] = lines(item({ grams: 300 }));
    l = withFraction(l, 0.5);
    l = typeGrams(l, '120', 0.5);
    expect(l.grams).toBe('120');
    expect(l.portion).toBe(240);
    expect(withFraction(l, 1).grams).toBe('240');
    expect(withFraction(l, 0.25).grams).toBe('60');
    expect(withFraction(withFraction(l, 0.5), 0.5).grams).toBe('120'); // repeating 1/2 keeps it
    expect(l.aiGrams).toBe(300); // the AI's first estimate never moves
  });

  it('weighed lines and products added by hand are not changed (hidden fats are, also before "Pridėti")', () => {
    let ls = mixed();
    ls[1] = { ...ls[1], weighed: true, weighedGrams: '118' };
    ls = applyFraction(ls, 0.25);
    expect(grams(ls)).toEqual(['60', '130', '2,5', '']);
    expect(lineGrams(ls[1])).toBe(118); // the weighed grams stay what they were
    expect(ls[3].portion).toBeNull();
  });

  it('an unreadable text changes only the text; a weighed or manual line keeps its portion', () => {
    const [l] = lines(item({ grams: 200 }));
    const t = typeGrams(l, '1x', 0.5);
    expect(t.grams).toBe('1x');
    expect(t.portion).toBe(200);
    const m = manualLine({ id: OIL, name: 'Aliejus' }, 'm1', 'c');
    expect(typeGrams(m, '30', 0.5).portion).toBeNull();
  });

  it('log items carry the share next to the AI estimate (also "Viskas" = 1), but not for a product added by hand', () => {
    let ls = [...lines(item({ grams: 240 })), manualLine({ id: OIL, name: 'Aliejus' }, 'm1', 'c')];
    ls = applyFraction(ls, 0.5);
    ls[1] = { ...ls[1], grams: '5' };
    const half = logItems(ls, 0.5);
    expect(half[0]).toMatchObject({ grams: 120, aiGramsEstimate: 240, eatenFraction: 0.5 });
    expect(half[1]).toMatchObject({ grams: 5, aiGramsEstimate: null, eatenFraction: null });
    expect(logItems(applyFraction(ls, 1), 1)[0]).toMatchObject({ aiGramsEstimate: 240, eatenFraction: 1 });
  });
});
