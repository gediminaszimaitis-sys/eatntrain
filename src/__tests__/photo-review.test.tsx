import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { FoodsApi } from '@/data/foods';
import type { PhotoResponse } from '@/domain/photo';
import { toReferenceFood } from '@/domain/reference-food';
import { newSession, PhotoReview } from '@/features/photo/photo-review';
import { lt } from '@/i18n/lt';
import { Confirmation, resetTestWorld, router } from '@/test-utils/helpers';
import { fakeDiary } from '@/test-utils/fake-diary';

const EGG = '11111111-1111-4111-8111-111111111111';
const RICE_DRY = '22222222-2222-4222-8222-222222222222';
const RICE_COOKED = '33333333-3333-4333-8333-333333333333';
const OIL = '44444444-4444-4444-8444-444444444444';
const f = (id: string, name: string, kcal: number | null) =>
  toReferenceFood({ id, source: 'usda', name, kcal_per100: kcal, protein_g_per100: 10, fat_g_per100: 5, carbs_g_per100: 20, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, note: null, doubtful: false, source_version: 'x' });
const TABLE = [f(EGG, 'Kiaušinis', 150), f(RICE_DRY, 'Ryžiai, sausi', 360), f(RICE_COOKED, 'Ryžiai, virti', 130), f(OIL, 'Aliejus', 880)];
const foodsApi = (): FoodsApi => ({ search: jest.fn().mockResolvedValue([TABLE[3]]), get: jest.fn(async (id: string) => TABLE.find((x) => x.id === id) ?? null) });

const base = { prepared: 'unknown' as const, include_by_default: true, suggested_food_id: null, estimate: null, warning: null, food_source: null };
const RESPONSE: PhotoResponse = {
  request_id: 'req', model: 'claude-test', dropped: 0,
  items: [
    { ...base, key: 'i1', name: 'kiaušinis', grams: 100, kind: 'food', match: 'matched', food_id: EGG, candidates: [{ food_id: EGG, name: 'Kiaušinis', state: '', source: 'reference' }] },
    { ...base, key: 'i2', name: 'virti ryžiai', grams: 180, kind: 'food', prepared: 'cooked', match: 'choose', food_id: null, warning: 'state_mismatch',
      candidates: [{ food_id: RICE_DRY, name: 'Ryžiai, sausi', state: 'žalias / sausas', source: 'reference' }, { food_id: RICE_COOKED, name: 'Ryžiai, virti', state: 'paruoštas / virtas', source: 'reference' }] },
    { ...base, key: 'i3', name: 'padažas', grams: 40, kind: 'food', match: 'none', food_id: null, candidates: [], estimate: { kcal: 200, protein_g: 1, fat_g: 10, carbs_g: 20 } },
    { ...base, key: 'i4', name: 'aliejus', grams: 10, kind: 'hidden_fat', include_by_default: false, match: 'matched', food_id: OIL, candidates: [{ food_id: OIL, name: 'Aliejus', state: '', source: 'reference' }] },
  ],
};

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const press = async (name: string | RegExp) => { await fireEvent.press(screen.getByRole('button', { name })); await settle(); };

async function open() {
  const diary = fakeDiary();
  const foods = foodsApi();
  await render(
    <>
      <PhotoReview response={RESPONSE} session={newSession('req', RESPONSE)} onSession={jest.fn()} foods={foods} diary={diary.api} day="2026-12-16" today="2026-12-16" meal="pietus" onMealChange={jest.fn()} onBack={jest.fn()} />
      <Confirmation />
    </>,
  );
  await settle();
  return { diary, foods };
}

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-16T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

describe('the review of a photo', () => {
  it('shows every line with grams, kcal and a tag; the values are counted from the table', async () => {
    await open();
    expect(screen.getByLabelText(`${lt.photo.lineGrams}: kiaušinis`).props.value).toBe('100');
    expect(screen.getByText(/≈.*150.*kcal/)).toBeTruthy(); // the egg: 100 g of 150 kcal per 100 g
    expect(screen.getByText(/≈.*80.*kcal.*AI spėjimas/)).toBeTruthy(); // the sauce: only the AI's guess, 40 g of 200
    expect(screen.getAllByText(lt.status.estimated).length).toBeGreaterThan(0);
    expect(screen.getByText(lt.status.unclear)).toBeTruthy(); // the sauce has no product: "Neaišku"
    expect(screen.getByText(lt.photo.hiddenTitle)).toBeTruthy(); // the oil is shown apart
  });

  it('a "choose" line: nothing chosen beforehand, a plain warning, and the meal cannot be logged until it is chosen or removed', async () => {
    const { diary } = await open();
    expect(screen.getByText(lt.photo.chooseQuestion('virti ryžiai'))).toBeTruthy();
    expect(screen.getByText(/Lėkštėje atrodo: virti ryžiai \(virtas\), o sąraše – žalias \/ sausas variantas/)).toBeTruthy();
    expect(screen.getByText(lt.photo.blockedChoice(1))).toBeTruthy();
    const log = screen.getByRole('button', { name: lt.photo.log });
    expect(log.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(log);
    expect(diary.api.logMeal).not.toHaveBeenCalled();
    // the line can be removed
    await press(lt.photo.removeAria('virti ryžiai'));
    expect(screen.queryByText(lt.photo.chooseQuestion('virti ryžiai'))).toBeNull();
    expect(screen.getByRole('button', { name: lt.photo.log }).props.accessibilityState.disabled).toBe(false);
  });

  it('logs the whole meal in ONE log_meal call: batch id, method photo, model, AI grams, tags; two taps make one call', async () => {
    const { diary } = await open();
    await fireEvent.press(screen.getByRole('radio', { name: lt.photo.candidateLabel('Ryžiai, virti', 'paruoštas / virtas') }));
    await settle();
    await fireEvent.changeText(screen.getByLabelText(`${lt.photo.lineGrams}: virti ryžiai`), '200');
    await press(lt.photo.addAria('aliejus'));
    const log = screen.getByRole('button', { name: lt.photo.log });
    await fireEvent.press(log);
    await fireEvent.press(log); // double tap
    await settle();
    expect(diary.api.logMeal).toHaveBeenCalledTimes(1);
    const req = diary.api.logMeal.mock.calls[0][0];
    expect(req).toMatchObject({ localDate: '2026-12-16', meal: 'pietus', method: 'photo', aiModel: 'claude-test' });
    expect(req.batchId).toBeTruthy();
    expect(req.items).toHaveLength(4);
    expect(new Set(req.items.map((i) => i.clientId)).size).toBe(4);
    const by = (n: string) => req.items.find((i) => ('name' in i ? i.name === n : false));
    expect(req.items[0]).toMatchObject({ referenceFoodId: EGG, confidence: 'estimated', aiGramsEstimate: 100, amount: { kind: 'grams', grams: 100 } });
    expect(req.items[1]).toMatchObject({ referenceFoodId: RICE_COOKED, confidence: 'estimated', aiGramsEstimate: 180, amount: { kind: 'grams', grams: 200 } }); // grams changed by eye: the first AI estimate stays
    expect(by('padažas')).toMatchObject({ referenceFoodId: null, grams: 40, aiGramsEstimate: 40, guess: { kcal: 200 } });
    expect(req.items[3]).toMatchObject({ referenceFoodId: OIL, aiGramsEstimate: 10 });
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/', params: {} });
    expect(screen.getByText(new RegExp(lt.photo.logged(4, 'Pietūs', 'šiandien')))).toBeTruthy();
  });

  it('"Atšaukti" takes back the whole meal', async () => {
    const { diary } = await open();
    await press(lt.photo.removeAria('virti ryžiai'));
    await press(lt.photo.log);
    await press(lt.common.cancel);
    expect(diary.api.deleteBatch).toHaveBeenCalledTimes(1); // one update for the whole meal, not one call per row
    expect(diary.api.setDeleted).not.toHaveBeenCalled();
    expect(diary.api.deleteBatch).toHaveBeenCalledWith(diary.api.logMeal.mock.calls[0][0].batchId);
    expect(diary.rows.filter((r) => r.batchId === diary.api.logMeal.mock.calls[0][0].batchId && !r.deleted)).toHaveLength(0);
    expect(screen.getByText(new RegExp(lt.photo.undone))).toBeTruthy();
  });

  it('"Patikrinta" only with the product confirmed, "Pasvėriau" and typed grams', async () => {
    const { diary } = await open();
    await press(lt.photo.removeAria('virti ryžiai'));
    await fireEvent.press(screen.getAllByRole('button', { name: lt.photo.check })[0]); // the egg's own panel
    await settle();
    await fireEvent.press(screen.getByRole('checkbox', { name: lt.photo.checkWeighed }));
    await settle();
    await fireEvent.changeText(screen.getByLabelText(`${lt.photo.checkGrams}: kiaušinis`), '95');
    await settle();
    expect(screen.queryByText(lt.status.verified)).toBeNull(); // product not confirmed yet
    await fireEvent.press(screen.getByRole('checkbox', { name: lt.photo.checkProduct }));
    await settle();
    expect(screen.getByText(lt.status.verified)).toBeTruthy();
    await press(lt.photo.log);
    expect(diary.api.logMeal.mock.calls[0][0].items[0]).toMatchObject({ confidence: 'verified', aiGramsEstimate: 100, amount: { kind: 'grams', grams: 95 } });
  });

  it('a failed log keeps the ids, so the retry is not a second entry', async () => {
    const { diary } = await open();
    await press(lt.photo.removeAria('virti ryžiai'));
    diary.api.logMeal.mockRejectedValueOnce(Object.assign(new Error('offline'), { name: 'DiaryError', kind: 'offline' }));
    await press(lt.photo.log);
    await press(lt.photo.log);
    const [a, b] = diary.api.logMeal.mock.calls.map((c) => c[0]);
    expect(b.batchId).toBe(a.batchId);
    expect(b.items.map((i) => i.clientId)).toEqual(a.items.map((i) => i.clientId));
  });

  it('both a raw and a cooked variant: a plain instruction, the suggested one first and tagged, nothing chosen', async () => {
    const withSuggestion: PhotoResponse = { ...RESPONSE, items: RESPONSE.items.map((i) => (i.key === 'i2' ? { ...i, suggested_food_id: RICE_COOKED } : i)) };
    await render(
      <PhotoReview response={withSuggestion} session={newSession('req2', withSuggestion)} onSession={jest.fn()} foods={foodsApi()} diary={fakeDiary().api} day="2026-12-16" today="2026-12-16" meal="pietus" onMealChange={jest.fn()} onBack={jest.fn()} />,
    );
    await settle();
    expect(screen.getByText('Patikrinkite: pasirinkite virtą ar sausą variantą')).toBeTruthy();
    const radios = screen.getAllByRole('radio').filter((r) => /Ryžiai/.test(r.props.accessibilityLabel));
    expect(radios[0].props.accessibilityLabel).toBe('Ryžiai, virti (paruoštas / virtas), Siūloma'); // first, tagged
    expect(radios.every((r) => r.props.accessibilityState.checked === false)).toBe(true); // but not chosen
    expect(screen.getByRole('button', { name: lt.photo.log }).props.accessibilityState.disabled).toBe(true);
  });

  it('hands every correction back, so "Atgal" and returning keeps them', async () => {
    const onSession = jest.fn();
    await render(<PhotoReview response={RESPONSE} session={newSession('req3', RESPONSE)} onSession={onSession} foods={foodsApi()} diary={fakeDiary().api} day="2026-12-16" today="2026-12-16" meal="pietus" onMealChange={jest.fn()} onBack={jest.fn()} />);
    await settle();
    expect(onSession).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(`${lt.photo.lineGrams}: kiaušinis`), '150');
    await settle();
    const kept = onSession.mock.calls.at(-1)[0];
    expect(kept.touched).toBe(true);
    expect(kept.lines.find((l: { key: string }) => l.key === 'i1').grams).toBe('150');
    // opening the review again with the kept state shows 150 g, and the same batch id
    await render(<PhotoReview response={RESPONSE} session={kept} onSession={jest.fn()} foods={foodsApi()} diary={fakeDiary().api} day="2026-12-16" today="2026-12-16" meal="pietus" onMealChange={jest.fn()} onBack={jest.fn()} />);
    await settle();
    expect(screen.getAllByLabelText(`${lt.photo.lineGrams}: kiaušinis`).at(-1)?.props.value).toBe('150');
  });

  it('"Kiek suvalgiau": a share scales the AI lines, repeating it changes nothing, typed grams rule, weighed lines stay, one log with the share', async () => {
    const { diary } = await open();
    await press(lt.photo.removeAria('virti ryžiai'));
    await fireEvent.press(screen.getByRole('radio', { name: '½' }));
    await settle();
    await fireEvent.press(screen.getByRole('radio', { name: '½' }));
    await settle();
    expect(screen.getByLabelText(`${lt.photo.lineGrams}: kiaušinis`).props.value).toBe('50');
    expect(screen.getByLabelText(`${lt.photo.lineGrams}: padažas`).props.value).toBe('20');
    // typed grams are what was eaten: 60 g at 1/2 is a 120 g portion
    await fireEvent.changeText(screen.getByLabelText(`${lt.photo.lineGrams}: kiaušinis`), '60');
    await settle();
    await fireEvent.press(screen.getByRole('radio', { name: lt.photo.fractionLabel[1] }));
    await settle();
    expect(screen.getByLabelText(`${lt.photo.lineGrams}: kiaušinis`).props.value).toBe('120');
    await fireEvent.press(screen.getByRole('radio', { name: '¼' }));
    await settle();
    expect(screen.getByLabelText(`${lt.photo.lineGrams}: kiaušinis`).props.value).toBe('30');
    // a weighed line keeps its grams and says so
    await fireEvent.press(screen.getAllByRole('button', { name: lt.photo.check })[0]);
    await settle();
    await fireEvent.press(screen.getByRole('checkbox', { name: lt.photo.checkWeighed }));
    await settle();
    await fireEvent.changeText(screen.getByLabelText(`${lt.photo.checkGrams}: kiaušinis`), '95');
    await settle();
    await fireEvent.press(screen.getByRole('radio', { name: '½' }));
    await settle();
    expect(screen.getByText(lt.photo.fractionWeighed)).toBeTruthy();
    await press(lt.photo.log);
    const items = diary.api.logMeal.mock.calls[0][0].items;
    expect(items[0]).toMatchObject({ aiGramsEstimate: 100, eatenFraction: 0.5, amount: { kind: 'grams', grams: 95 } });
    expect(items[1]).toMatchObject({ aiGramsEstimate: 40, eatenFraction: 0.5, grams: 20 });
  });
});

describe('a drink in the photo (unit ml)', () => {
  const COLA = '55555555-5555-4555-8555-555555555555';
  const cola = { ...f(COLA, 'Cola', 42), basis: 'ml' as const };
  const DRINKS: PhotoResponse = {
    request_id: 'req', model: 'claude-test', dropped: 0,
    items: [
      { ...base, key: 'd1', name: 'cola', grams: 330, kind: 'food', match: 'matched', food_id: COLA, food_source: 'own', candidates: [{ food_id: COLA, name: 'Cola', state: '', source: 'own', unit: 'ml' }] },
      { ...base, key: 'd2', name: 'kiaušinis', grams: 100, kind: 'food', match: 'matched', food_id: EGG, candidates: [{ food_id: EGG, name: 'Kiaušinis', state: '', source: 'reference', unit: 'g' }] },
    ],
  };
  async function openDrinks() {
    const diary = fakeDiary();
    const foods: FoodsApi = { search: jest.fn().mockResolvedValue([]), get: jest.fn(async (id: string) => (id === COLA ? cola : TABLE.find((x) => x.id === id) ?? null)) };
    await render(
      <>
        <PhotoReview response={DRINKS} session={newSession('req', DRINKS)} onSession={jest.fn()} foods={foods} diary={diary.api} day="2026-12-16" today="2026-12-16" meal="pietus" onMealChange={jest.fn()} onBack={jest.fn()} />
        <Confirmation />
      </>,
    );
    await settle();
    return { diary };
  }

  it('starts with an EMPTY ml field, says what the AI guessed (not as ml), and names the line that waits for an amount', async () => {
    const { diary } = await openDrinks();
    expect(screen.getByLabelText(`${lt.photo.lineMl}: cola`).props.value).toBe('');
    expect(screen.queryByLabelText(`${lt.photo.lineGrams}: cola`)).toBeNull();
    expect(screen.getByText(lt.photo.aiGuessMl('330 g'))).toBeTruthy();
    expect(screen.getByText(lt.photo.blockedMl(1))).toBeTruthy();
    expect(screen.getByText(lt.photo.waitingLine('Cola'))).toBeTruthy();
    const log = screen.getByRole('button', { name: lt.photo.log });
    expect(log.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(log);
    expect(diary.api.logMeal).not.toHaveBeenCalled(); // nothing is written and nothing silently disappears
  });

  it('the person can remove the waiting line, or fill it in; a filled drink is logged in ml', async () => {
    const { diary } = await openDrinks();
    await fireEvent.changeText(screen.getByLabelText(`${lt.photo.lineMl}: cola`), '330');
    await settle();
    expect(screen.getByText(/≈.*139.*kcal/)).toBeTruthy(); // 330 ml of 42 kcal per 100 ml
    expect(screen.queryByText(lt.photo.waitingTitle)).toBeNull();
    await press(lt.photo.log);
    const items = diary.api.logMeal.mock.calls[0][0].items;
    expect(items[0]).toEqual({ clientId: expect.any(String), foodId: COLA, ml: 330, confidence: 'estimated' });
    expect(items[1]).toMatchObject({ referenceFoodId: EGG, amount: { kind: 'grams', grams: 100 } });
    expect(diary.rows[0]).toMatchObject({ basis: 'ml', ml: 330, grams: null });
  });

  it('removing the waiting drink line leaves the food line loggable', async () => {
    await openDrinks();
    await press(lt.photo.removeAria('cola'));
    expect(screen.getByRole('button', { name: lt.photo.log }).props.accessibilityState.disabled).toBe(false);
  });
});
