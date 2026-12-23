import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { createDiaryApi, type DiaryClient } from '@/data/diary';
import type { FoodsApi } from '@/data/foods';
import { parsePhotoResponse, type PhotoResponse } from '@/domain/photo';
import { linesFromTextResponse, parseTextResponse } from '@/domain/text-log';
import { toReferenceFood } from '@/domain/reference-food';
import { newSession, PhotoReview } from '@/features/photo/photo-review';
import { newTextSession, TextReview } from '@/features/text/text-review';
import { lt } from '@/i18n/lt';
import { Confirmation, resetTestWorld } from '@/test-utils/helpers';
import { fakeDiary } from '@/test-utils/fake-diary';

const TODAY = '2026-12-23';
const CHICKEN = '11111111-1111-4111-8111-111111111111';
const LETTUCE = '22222222-2222-4222-8222-222222222222';
const BREAD = '33333333-3333-4333-8333-333333333333';
const f = (id: string, name: string, kcal: number | null) =>
  toReferenceFood({ id, source: 'usda', name, kcal_per100: kcal, protein_g_per100: 10, fat_g_per100: 5, carbs_g_per100: 20, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, note: null, doubtful: false, source_version: 'x' });
const TABLE = [f(CHICKEN, 'Vištiena', 200), f(LETTUCE, 'Salotos', null), f(BREAD, 'Duona', 250)];
const foodsApi = (): FoodsApi => ({ search: jest.fn().mockResolvedValue([]), get: jest.fn(async (id: string) => TABLE.find((x) => x.id === id) ?? null) });

const base = { prepared: 'cooked', include_by_default: true, suggested_food_id: null, estimate: null, warning: null, food_source: 'reference', kind: 'food', match: 'matched' };
const item = (key: string, name: string, id: string, grams: number, over: Record<string, unknown> = {}) => ({ ...base, key, name, grams, food_id: id, candidates: [{ food_id: id, name, state: '', source: 'reference' }], dish: null, ...over });
const ITEMS = [
  item('i1', 'vištiena', CHICKEN, 100, { dish: 'Cezario salotos' }),
  item('i2', 'salotos', LETTUCE, 50, { dish: 'Cezario salotos' }),
  item('i3', 'duona', BREAD, 40),
];
const RESPONSE = parsePhotoResponse({ request_id: 'req', model: 'claude-test', dropped: 0, items: ITEMS }) as PhotoResponse;

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const press = async (name: string | RegExp) => { await fireEvent.press(screen.getByRole('button', { name })); await settle(); };

async function openPhoto(response = RESPONSE) {
  const diary = fakeDiary();
  await render(
    <>
      <PhotoReview response={response} session={newSession('req', response)} onSession={jest.fn()} foods={foodsApi()} diary={diary.api} day={TODAY} today={TODAY} meal="pietus" onMealChange={jest.fn()} onBack={jest.fn()} />
      <Confirmation />
    </>,
  );
  await settle();
  return { diary };
}

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

describe('the dish card in the review of a photo', () => {
  it('shows ONE card with the name, the total weight, kcal and the weakest tag; the parts are hidden until "Rodyti sudėtį"', async () => {
    await openPhoto();
    expect(screen.getByDisplayValue('Cezario salotos')).toBeTruthy();
    expect(screen.getByText('150 g')).toBeTruthy(); // 100 + 50
    expect(screen.getByText(/200\s*kcal/)).toBeTruthy(); // 100 g of 200 kcal; the lettuce has no kcal: unknown, not 0
    expect(screen.getByText(lt.dish.totalKnown(1, 2))).toBeTruthy(); // how many parts know it
    expect(screen.getAllByText(lt.status.estimated)).toHaveLength(2); // the card and the bread line: a text tag, not only colour
    expect(screen.queryByLabelText(`${lt.photo.lineGrams}: vištiena`)).toBeNull();
    await press(lt.dish.showPartsAria('Cezario salotos'));
    expect(screen.getByLabelText(`${lt.photo.lineGrams}: vištiena`)).toBeTruthy();
    expect(screen.getByLabelText(`${lt.photo.lineGrams}: salotos`)).toBeTruthy();
    expect(screen.getByRole('button', { name: lt.dish.hidePartsAria('Cezario salotos') })).toBeTruthy();
  });

  it('a separate food stays a plain line', async () => {
    await openPhoto();
    expect(screen.getByLabelText(`${lt.photo.lineGrams}: duona`)).toBeTruthy();
  });

  it('editing a part changes the card total', async () => {
    await openPhoto();
    await press(lt.dish.showPartsAria('Cezario salotos'));
    await fireEvent.changeText(screen.getByLabelText(`${lt.photo.lineGrams}: vištiena`), '200');
    await settle();
    expect(screen.getByText('250 g')).toBeTruthy();
  });

  it('"Pridėti" logs the parts with ONE dish id and the card name; the separate food has none', async () => {
    const { diary } = await openPhoto();
    await press(lt.photo.log);
    const items = diary.api.logMeal.mock.calls[0][0].items;
    expect(items).toHaveLength(3);
    const [a, b, c] = items;
    expect(a.dishId).toBeTruthy();
    expect(a.dishId).toBe(b.dishId);
    expect(a.dishName).toBe('Cezario salotos');
    expect(b.dishName).toBe('Cezario salotos');
    expect(c.dishId).toBeUndefined();
    expect(c.dishName).toBeUndefined();
  });

  it('a renamed dish is logged with the new name on every part', async () => {
    const { diary } = await openPhoto();
    await fireEvent.changeText(screen.getByDisplayValue('Cezario salotos'), 'Mano pietūs');
    await settle();
    await press(lt.photo.log);
    expect(diary.api.logMeal.mock.calls[0][0].items.slice(0, 2).map((i) => i.dishName)).toEqual(['Mano pietūs', 'Mano pietūs']);
  });

  it('a blank dish name shows an error and "Pridėti" waits', async () => {
    const { diary } = await openPhoto();
    await fireEvent.changeText(screen.getByDisplayValue('Cezario salotos'), '  ');
    await settle();
    expect(screen.getByText('⚠ ' + lt.dish.nameError)).toBeTruthy();
    expect(screen.getByRole('button', { name: lt.photo.log }).props.accessibilityState.disabled).toBe(true);
    expect(diary.api.logMeal).not.toHaveBeenCalled();
  });

  it('a retry after a failure sends the SAME dish id and client ids (never a second dish)', async () => {
    const { diary } = await openPhoto();
    const real = diary.api.logMeal.getMockImplementation()!;
    diary.api.logMeal.mockImplementationOnce(async () => { throw new (await import('@/data/diary')).DiaryError('offline'); });
    await press(lt.photo.log);
    diary.api.logMeal.mockImplementation(real);
    await press(lt.states.retry);
    const [first, second] = diary.api.logMeal.mock.calls.map((c) => c[0]);
    expect(second.items.map((i) => [i.clientId, i.dishId])).toEqual(first.items.map((i) => [i.clientId, i.dishId]));
  });

  it('removing a part leaves a single part: it is shown and logged as a plain line (no dish)', async () => {
    const { diary } = await openPhoto();
    await press(lt.dish.showPartsAria('Cezario salotos'));
    await press(lt.photo.removeAria('salotos'));
    expect(screen.queryByDisplayValue('Cezario salotos')).toBeNull();
    await press(lt.photo.log);
    expect(diary.api.logMeal.mock.calls[0][0].items.every((i) => i.dishId === undefined)).toBe(true);
  });

  it('a part without grams opens the parts at once and says so', async () => {
    await openPhoto();
    await press(lt.dish.showPartsAria('Cezario salotos'));
    await fireEvent.changeText(screen.getByLabelText(`${lt.photo.lineGrams}: salotos`), '');
    await settle();
    await press(lt.dish.hidePartsAria('Cezario salotos'));
    expect(screen.getByText(lt.dish.needsAttention)).toBeTruthy();
    expect(screen.getAllByText(lt.dish.weightKnown(1, 2)).length).toBeGreaterThan(0);
  });

  it('an answer without dishes (an older saved one) looks and logs as before', async () => {
    const old = parsePhotoResponse({ request_id: 'req', model: 'm', dropped: 0, items: ITEMS.map(({ dish: _d, ...rest }) => rest) }) as PhotoResponse;
    const { diary } = await openPhoto(old);
    expect(screen.queryByText(lt.dish.showParts)).toBeNull();
    await press(lt.photo.log);
    expect(diary.api.logMeal.mock.calls[0][0].items.every((i) => i.dishId === undefined)).toBe(true);
  });
});

describe('the dish card in the review of a text', () => {
  const TEXT = parseTextResponse({
    request_id: 'req', model: 'claude-test', mode: 'text', today: TODAY, dropped: 0,
    items: [
      item('a', 'vištiena', CHICKEN, 100, { dish: 'Cezario salotos', day: '2026-12-22', meal: 'pietus' }),
      item('b', 'salotos', LETTUCE, 50, { dish: 'Cezario salotos', day: '2026-12-22', meal: 'pietus' }),
      item('c', 'duona', BREAD, 40, { day: '2026-12-22', meal: 'pietus' }),
    ],
  })!;
  async function openText() {
    const diary = fakeDiary();
    let n = 0;
    await render(
      <>
        <TextReview response={TEXT} session={newTextSession('req', linesFromTextResponse(TEXT, () => `cid-${++n}`))} onSession={jest.fn()} foods={foodsApi()} diary={diary.api} defaults={{ day: TODAY, meal: 'vakariene' }} today={TODAY} onBack={jest.fn()} onLabel={jest.fn()} />
        <Confirmation />
      </>,
    );
    await settle();
    return { diary };
  }
  it('shows the card in its group and logs the parts with one dish id', async () => {
    const { diary } = await openText();
    expect(screen.getByDisplayValue('Cezario salotos')).toBeTruthy();
    expect(screen.getByText('150 g')).toBeTruthy();
    await press(lt.text.log);
    const items = diary.api.logMeal.mock.calls[0][0].items;
    expect(items[0].dishId).toBe(items[1].dishId);
    expect(items[0].dishName).toBe('Cezario salotos');
    expect(items[2].dishId).toBeUndefined();
  });
});

describe('log_meal gets the dish keys', () => {
  it('sends dish_id and dish_name on a part, and nothing for a plain food', async () => {
    const calls: unknown[][] = [];
    const client = { rpc: (name: string, args: unknown) => { calls.push([name, args]); return Promise.resolve({ data: [], error: null }); } } as unknown as DiaryClient;
    await createDiaryApi(client).logMeal({
      batchId: 'b', localDate: TODAY, meal: 'pietus',
      items: [{ clientId: 'c1', foodId: CHICKEN, grams: 100, dishId: 'dd', dishName: 'Sriuba' }, { clientId: 'c2', foodId: BREAD, grams: 40 }, { clientId: 'c3', foodId: BREAD, grams: 40, dishId: 'dd' }],
    });
    const items = (calls[0][1] as { p_items: Record<string, unknown>[] }).p_items;
    expect(items[0]).toMatchObject({ dish_id: 'dd', dish_name: 'Sriuba' });
    expect(items[1]).not.toHaveProperty('dish_id');
    expect(items[2]).not.toHaveProperty('dish_id'); // both or none
  });
});
