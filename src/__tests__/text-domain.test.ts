import { manualLine, type Line } from '@/domain/photo';
import { DAYS_AHEAD, DAYS_BACK, TEXT_MAX, choiceOf, cleanText, estimateOnly, groupLines, linesFromTextResponse, parseTextResponse, planLogs, suggestedDay, type TextLine } from '@/domain/text-log';

const TODAY = '2026-12-23';
const EGG = '11111111-1111-4111-8111-111111111111';
const item = (over: Record<string, unknown> = {}) => ({
  key: 'i1', name: 'kiaušinis', grams: 100, kind: 'food', include_by_default: true, prepared: 'raw', match: 'matched', food_id: EGG, food_source: 'reference',
  suggested_food_id: null, warning: null, estimate: null, candidates: [{ food_id: EGG, name: 'Kiaušinis', state: '', source: 'reference' }], day: null, meal: null, ...over,
});
const answer = (items: unknown[], over: Record<string, unknown> = {}) => ({ request_id: 'r', model: 'm', mode: 'text', today: TODAY, dropped: 0, items, ...over });
let n = 0;
const ids = () => `id-${++n}`;
const lines = (items: unknown[]): TextLine[] => linesFromTextResponse(parseTextResponse(answer(items))!, ids);

describe('the text and the days', () => {
  it('cleans the text like the function does', () => {
    expect(cleanText('  vakar   <b>pusryčiai</b>\n')).toBe('vakar b pusryčiai /b');
    expect(cleanText('   ')).toBeNull();
    expect(cleanText('a'.repeat(TEXT_MAX))).toHaveLength(TEXT_MAX);
    expect(cleanText('a'.repeat(TEXT_MAX + 1))).toBeNull();
  });
  it('accepts a suggested day only if real and from 30 days back to 14 days ahead', () => {
    expect(DAYS_BACK).toBe(30);
    expect(DAYS_AHEAD).toBe(14);
    expect(suggestedDay('2026-12-21', TODAY)).toBe('2026-12-21');
    expect(suggestedDay('2026-11-23', TODAY)).toBe('2026-11-23');
    expect(suggestedDay('2026-11-22', TODAY)).toBeNull();
    expect(suggestedDay('2027-01-06', TODAY)).toBe('2027-01-06');
    expect(suggestedDay('2027-01-07', TODAY)).toBeNull();
    expect(suggestedDay('2026-02-30', TODAY)).toBeNull();
    expect(suggestedDay(5, TODAY)).toBeNull();
  });
});

describe('the answer for a text', () => {
  it('keeps day and meal per item, drops bad ones to null', () => {
    const r = parseTextResponse(answer([item({ key: 'a', day: '2026-12-21', meal: 'pusryciai' }), item({ key: 'b', day: '1999-01-01', meal: 'brunch' })]))!;
    expect(r.suggestions).toEqual({ a: { day: '2026-12-21', meal: 'pusryciai' }, b: { day: null, meal: null } });
    expect(r.today).toBe(TODAY);
  });
  it('is not an answer without the text mode or today', () => {
    expect(parseTextResponse(answer([item()], { mode: undefined }))).toBeNull();
    expect(parseTextResponse(answer([item()], { today: 'x' }))).toBeNull();
    expect(parseTextResponse({ nope: 1 })).toBeNull();
  });
  it('the lines carry the suggestions', () => {
    const l = lines([item({ day: '2026-12-21', meal: 'pietus' })]);
    expect(l[0]).toMatchObject({ day: '2026-12-21', meal: 'pietus', foodId: EGG });
  });
});

describe('groups by day and meal', () => {
  const set = lines([
    item({ key: 'a', day: '2026-12-21', meal: 'pusryciai' }),
    item({ key: 'b', day: '2026-12-21', meal: 'pietus' }),
    item({ key: 'c', day: '2026-12-21', meal: 'pusryciai' }),
    item({ key: 'd', day: null, meal: null }),
  ]);
  const defaults = { day: TODAY, meal: 'vakariene' as const };
  it('groups in the order of the text and skips removed lines', () => {
    expect(groupLines(set).map((g) => [g.key, g.lines.map((l) => l.key)])).toEqual([
      ['2026-12-21|pusryciai', ['a', 'c']],
      ['2026-12-21|pietus', ['b']],
      ['-|-', ['d']],
    ]);
    const removed = set.map((l) => (l.key === 'b' ? { ...l, removed: true } : l));
    expect(groupLines(removed).map((g) => g.key)).toEqual(['2026-12-21|pusryciai', '-|-']);
  });
  it('a group is logged as the person changed it, else as the text said, else as the open day and meal', () => {
    const [g1, , g3] = groupLines(set);
    expect(choiceOf(g1, {}, defaults)).toEqual({ day: '2026-12-21', meal: 'pusryciai' });
    expect(choiceOf(g3, {}, defaults)).toEqual(defaults);
    expect(choiceOf(g1, { [g1.key]: { day: '2026-12-22' } }, defaults)).toEqual({ day: '2026-12-22', meal: 'pusryciai' });
  });
  it('plans one log per day and meal; groups that end on the same day and meal become one', () => {
    expect(planLogs(set, {}, defaults).map((p) => [p.key, p.lines.map((l) => l.key)])).toEqual([
      ['2026-12-21|pusryciai', ['a', 'c']],
      ['2026-12-21|pietus', ['b']],
      [`${TODAY}|vakariene`, ['d']],
    ]);
    const merged = planLogs(set, { '2026-12-21|pietus': { meal: 'pusryciai' } }, defaults);
    expect(merged.map((p) => [p.key, p.lines.map((l) => l.key)])).toEqual([
      ['2026-12-21|pusryciai', ['a', 'c', 'b']],
      [`${TODAY}|vakariene`, ['d']],
    ]);
  });
  it('lines already logged are left out (a retry never writes them twice); hidden fats and removed lines are not planned', () => {
    const done = new Set([set[0].clientId, set[2].clientId]);
    expect(planLogs(set, {}, defaults, done).map((p) => p.key)).toEqual(['2026-12-21|pietus', `${TODAY}|vakariene`]);
    const hidden = set.map((l) => (l.key === 'd' ? { ...l, included: false } : l));
    expect(planLogs(hidden, {}, defaults).map((p) => p.key)).toEqual(['2026-12-21|pusryciai', '2026-12-21|pietus']);
  });
  it('the client ids stay the same, so a retry sends the same entries', () => {
    expect(planLogs(set, {}, defaults)[0].lines.map((l) => l.clientId)).toEqual(planLogs(set, {}, defaults)[0].lines.map((l) => l.clientId));
    expect(new Set(set.map((l) => l.clientId)).size).toBe(set.length);
  });
});

describe('lines that only have the AI estimate', () => {
  it('are the ones with no product and no candidates', () => {
    const none = lines([item({ match: 'none', food_id: null, candidates: [], estimate: { kcal: 200, protein_g: 5, fat_g: 10, carbs_g: 20 } })])[0];
    expect(estimateOnly(none)).toBe(true);
    expect(estimateOnly(lines([item()])[0])).toBe(false);
    const hand: Line = manualLine({ id: EGG, name: 'Kiaušinis' }, 'm1', 'c');
    expect(estimateOnly(hand)).toBe(false);
  });
});
