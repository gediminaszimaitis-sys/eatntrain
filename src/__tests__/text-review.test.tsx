import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { DiaryError } from '@/data/diary';
import type { FoodsApi } from '@/data/foods';
import { linesFromTextResponse, parseTextResponse } from '@/domain/text-log';
import { toReferenceFood } from '@/domain/reference-food';
import { dayHeading, newTextSession, TextReview } from '@/features/text/text-review';
import { lt } from '@/i18n/lt';
import { Confirmation, resetTestWorld, router } from '@/test-utils/helpers';
import { fakeDiary } from '@/test-utils/fake-diary';

const TODAY = '2026-12-23';
const EGG = '11111111-1111-4111-8111-111111111111';
const RICE = '33333333-3333-4333-8333-333333333333';
const f = (id: string, name: string) =>
  toReferenceFood({ id, source: 'usda', name, kcal_per100: 150, protein_g_per100: 10, fat_g_per100: 5, carbs_g_per100: 20, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, doubtful: false, note: null, portions: [] } as never);
const TABLE = [f(EGG, 'Kiaušinis'), f(RICE, 'Ryžiai, virti')];
const foodsApi = (): FoodsApi => ({ search: jest.fn().mockResolvedValue([TABLE[0]]), get: jest.fn(async (id: string) => TABLE.find((x) => x.id === id) ?? null) });

const base = { prepared: 'cooked', include_by_default: true, suggested_food_id: null, estimate: null, warning: null, food_source: 'reference', kind: 'food' };
const item = (key: string, name: string, id: string, day: string | null, meal: string | null, over: Record<string, unknown> = {}) => ({
  ...base, key, name, grams: 100, match: 'matched', food_id: id, candidates: [{ food_id: id, name, state: '', source: 'reference' }], day, meal, ...over,
});
const RESPONSE = parseTextResponse({
  request_id: 'req', model: 'claude-test', mode: 'text', today: TODAY, dropped: 0,
  items: [
    item('a', 'kiaušinis', EGG, '2026-12-21', 'pusryciai'),
    item('b', 'ryžiai', RICE, '2026-12-21', 'pietus'),
    item('c', 'dešrelė', EGG, null, null, { match: 'none', food_id: null, candidates: [], estimate: { kcal: 250, protein_g: 12, fat_g: 20, carbs_g: 2 } }),
  ],
})!;

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const press = async (name: string | RegExp) => { await fireEvent.press(screen.getByRole('button', { name })); await settle(); };

async function open(onLabel = jest.fn()) {
  const diary = fakeDiary();
  const foods = foodsApi();
  const onSession = jest.fn();
  await render(
    <>
      <TextReview response={RESPONSE} session={newTextSession('req', linesFromTextResponse(RESPONSE, (() => { let n = 0; return () => `cid-${++n}`; })()))} onSession={onSession} foods={foods} diary={diary.api} defaults={{ day: TODAY, meal: 'vakariene' }} today={TODAY} onBack={jest.fn()} onLabel={onLabel} />
      <Confirmation />
    </>,
  );
  await settle();
  return { diary, foods, onLabel, onSession };
}

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

describe('the review of a text', () => {
  it('groups the lines under a heading per day and meal, and says where each day and meal came from', async () => {
    await open();
    expect(screen.getByRole('heading', { name: lt.text.groupTitle(dayHeading('2026-12-21'), lt.meals.pusryciai) })).toBeTruthy();
    expect(screen.getByRole('heading', { name: lt.text.groupTitle(dayHeading('2026-12-21'), lt.meals.pietus) })).toBeTruthy();
    // the text said nothing for the sausage: the open day and the meal for the time of day
    expect(screen.getByRole('heading', { name: lt.text.groupTitle(dayHeading(TODAY), lt.meals.vakariene) })).toBeTruthy();
    expect(screen.getByText(lt.text.groupNotSaid)).toBeTruthy();
    expect(dayHeading('2026-12-21')).toBe('Pirmadienis, gruod. 21');
  });

  it('a line without a product shows "Neaišku" with the estimate, suggestions by name, and the label button', async () => {
    const { onLabel } = await open();
    expect(screen.getByText(lt.status.unclear)).toBeTruthy();
    expect(screen.getByText(lt.text.estimateOnly)).toBeTruthy();
    await act(async () => { await jest.advanceTimersByTimeAsync(400); }); // the search starts after a short pause in typing
    expect(screen.getByRole('radio', { name: 'Kiaušinis' })).toBeTruthy(); // found by name, not chosen
    await press(new RegExp(lt.text.labelButton));
    expect(onLabel).toHaveBeenCalledWith('c');
  });

  it('logs one log_meal per day and meal, each with its own batch, method "claude" and the model; the notice undoes all', async () => {
    const { diary } = await open();
    await press(lt.text.log);
    const calls = diary.api.logMeal.mock.calls.map((c) => c[0]);
    expect(calls.map((c) => [c.localDate, c.meal, c.items.length])).toEqual([['2026-12-21', 'pusryciai', 1], ['2026-12-21', 'pietus', 1], [TODAY, 'vakariene', 1]]);
    expect(new Set(calls.map((c) => c.batchId)).size).toBe(3);
    expect(new Set(calls.map((c) => c.method))).toEqual(new Set(['claude']));
    expect(calls[0].aiModel).toBe('claude-test');
    expect(screen.getByText(new RegExp(lt.text.logged(3, 3).slice(2)))).toBeTruthy();
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/', params: { diena: '2026-12-21' } });
    await press(lt.common.cancel);
    expect(diary.api.deleteBatch).toHaveBeenCalledTimes(3);
  });

  it('a group can get another day and meal; groups that end up the same are logged together', async () => {
    const { diary } = await open();
    await fireEvent.press(screen.getAllByRole('button', { name: lt.text.dayNext })[0]);
    await settle();
    expect(screen.getByRole('heading', { name: lt.text.groupTitle(dayHeading('2026-12-22'), lt.meals.pusryciai) })).toBeTruthy();
    expect(screen.getByText(lt.text.groupChanged)).toBeTruthy();
    await press(lt.text.log);
    expect(diary.api.logMeal.mock.calls.map((c) => [c[0].localDate, c[0].meal])).toEqual([['2026-12-22', 'pusryciai'], ['2026-12-21', 'pietus'], [TODAY, 'vakariene']]);
  });

  it('a failure in the second group: the first is kept, the retry writes only the rest and the first batch id is not reused', async () => {
    const { diary } = await open();
    const real = diary.api.logMeal.getMockImplementation()!;
    let n = 0;
    diary.api.logMeal.mockImplementation(async (r) => {
      n += 1;
      if (n === 2) throw new DiaryError('offline');
      return real(r);
    });
    await press(lt.text.log);
    expect(diary.api.logMeal).toHaveBeenCalledTimes(2);
    expect(screen.getByText(new RegExp(lt.text.partialTitle(1, 3)))).toBeTruthy();
    expect(screen.getByText(lt.text.loggedCount(1))).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
    await press(lt.states.retry);
    // the first group is not sent again: calls 3 and 4 are the second and third group
    const sent = diary.api.logMeal.mock.calls.map((c) => c[0]);
    expect(sent).toHaveLength(4);
    expect(sent[2].meal).toBe('pietus');
    expect(sent[3].meal).toBe('vakariene');
    expect(sent[2].batchId).toBe(sent[1].batchId); // the batch of the failed group is kept for the retry
    expect(router.replace).toHaveBeenCalled();
  });

  it('removing every line leaves nothing to log', async () => {
    await open();
    await press(lt.photo.removeAria('kiaušinis'));
    await press(lt.photo.removeAria('ryžiai'));
    await press(lt.photo.removeAria('dešrelė'));
    expect(screen.getByText(lt.photo.totalEmpty)).toBeTruthy();
    expect(screen.getByRole('button', { name: lt.text.log }).props.accessibilityState.disabled).toBe(true);
  });
});
