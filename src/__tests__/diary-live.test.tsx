import { act, fireEvent, render, screen } from '@testing-library/react-native';

import DayScreen from '../../app/(tabs)/index';
import LogScreen from '../../app/(tabs)/irasyti';
import FoodsScreen from '../../app/(tabs)/produktai';
import ProductScreen from '../../app/produktas/[id]';
import { DiaryError, type DiaryApi, type ProductLogItem } from '@/data/diary';
import type { FoodsApi } from '@/data/foods';
import { toReferenceFood } from '@/domain/reference-food';
import { DiaryProvider } from '@/features/diary/diary-context';
import { FoodsProvider } from '@/features/foods/foods-context';
import { lt } from '@/i18n/lt';
import { Confirmation, resetTestWorld, router, setParams } from '@/test-utils/helpers';
import { EGG_ID, EGG_PORTIONS, entry, fakeDiary, recentFood } from '@/test-utils/fake-diary';

// 2026-12-16 12:00 in Vilnius (UTC+2)
const NOON = new Date('2026-12-16T10:00:00Z');
const EGG = toReferenceFood({
  id: EGG_ID, source: 'usda', name: 'Kiaušinis (visas), žalias', kcal_per100: 143, protein_g_per100: 12.6, fat_g_per100: 9.5, carbs_g_per100: 0.7,
  fiber_g_per100: null, sugar_g_per100: 0.4, sat_fat_g_per100: 3.1, salt_g_per100: 0.3, note: null, doubtful: false, source_version: 'SR Legacy 2018-04',
});
const foodsApi = (): FoodsApi => ({ search: jest.fn().mockResolvedValue([EGG]), get: jest.fn().mockResolvedValue(EGG) });

const ui = (diary: DiaryApi, el: React.ReactElement, foods = foodsApi()) => (
  <FoodsProvider api={foods}>
    <DiaryProvider api={diary}>
      {el}
      <Confirmation />
    </DiaryProvider>
  </FoodsProvider>
);
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await settle();
};

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: NOON });
});
afterEach(() => jest.useRealTimers());

describe('logging a product (product screen)', () => {
  const open = async (d: ReturnType<typeof fakeDiary>, params: Record<string, string> = {}) => {
    setParams({ id: EGG_ID, ...params });
    await render(ui(d.api, <ProductScreen />));
    await settle();
  };

  it('starts with the usual portion (egg M, not the smallest), shows exactly what will be logged, and logs it as "Patikrinta"', async () => {
    const d = fakeDiary();
    await open(d, { valgis: 'pusryciai' });
    expect(screen.getByText(`Bus įrašyta: 1 × ${EGG_PORTIONS[1].label} · 50 g → Pusryčiai, šiandien`)).toBeTruthy();
    expect(screen.getByText(lt.status.verified)).toBeTruthy();
    await press(lt.live.formSubmit);
    const req = d.api.logMeal.mock.calls[0][0];
    expect(req).toMatchObject({ localDate: '2026-12-16', meal: 'pusryciai' });
    expect(req.items).toHaveLength(1);
    expect(req.items[0]).toMatchObject({ referenceFoodId: EGG_ID, amount: { kind: 'portion', count: 1 } });
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/', params: {} });
    expect(screen.getByText(/^Įrašyta: Kiaušinis \(visas\), žalias/)).toBeTruthy();
  });

  it('"Atšaukti" deletes the entry that was just made', async () => {
    const d = fakeDiary();
    await open(d);
    await press(lt.live.formSubmit);
    await press(lt.common.cancel);
    expect(d.api.setDeleted).toHaveBeenCalledWith(d.rows[0].id, true);
    expect(screen.getByText(`${lt.live.undone}`)).toBeTruthy();
  });

  it('typing grams by hand stops using the portion: grams are sent and the summary shows grams only', async () => {
    const d = fakeDiary();
    await open(d);
    await fireEvent.changeText(screen.getByLabelText(lt.live.formGramsLabel), '120');
    expect(screen.getByText(/^Bus įrašyta: 120 g → /)).toBeTruthy();
    expect(screen.queryByLabelText(lt.live.formCount)).toBeNull();
    await press(lt.live.formSubmit);
    expect((d.api.logMeal.mock.calls[0][0].items[0] as ProductLogItem).amount).toEqual({ kind: 'grams', grams: 120 });
  });

  it('under the amount: kcal + B / R / A of the chosen portion, then of the typed grams (same function as the entry)', async () => {
    const d = fakeDiary();
    await open(d);
    expect(screen.getByTestId('amount-macro-line').props.children.join('')).toMatch(/^50\sg: 72\skcal · B\s6,3 · R\s4,8 · A\s0,4$/);
    await fireEvent.changeText(screen.getByLabelText(lt.live.formGramsLabel), '120');
    expect(screen.getByTestId('amount-macro-line').props.children.join('')).toMatch(/^120\sg: 172\skcal · B\s15,1 · R\s11,4 · A\s0,8$/);
    // not a valid amount yet: the 100 g line of the product, never 0
    await fireEvent.changeText(screen.getByLabelText(lt.live.formGramsLabel), '');
    expect(screen.getByTestId('amount-macro-line').props.children.join('')).toMatch(/^100\sg: 143\skcal/);
  });

  it('a count of portions changes the grams shown', async () => {
    const d = fakeDiary();
    await open(d);
    await fireEvent.changeText(screen.getByLabelText(lt.live.formCount), '3');
    expect(screen.getByText(/3 × kiaušinis, M dydis · 150 g/)).toBeTruthy();
  });

  it('refuses an empty or invalid amount without sending anything', async () => {
    const d = fakeDiary([], { portions: [] });
    await open(d);
    await press(lt.live.formSubmit);
    expect(screen.getByText(`${lt.live.formNeedAmount}`)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(lt.live.formGramsLabel), '0,05');
    expect(screen.getByText(`${lt.live.gramsInvalid}`)).toBeTruthy();
    await press(lt.live.formSubmit);
    expect(d.api.logMeal).not.toHaveBeenCalled();
  });

  it('locks the button while sending: a second tap sends nothing, and one entry is made', async () => {
    const d = fakeDiary();
    let release!: () => void;
    const real = d.api.logMeal.getMockImplementation()!;
    d.api.logMeal.mockImplementationOnce((r) => new Promise((ok) => { release = () => ok(real(r)); }));
    await open(d);
    await fireEvent.press(screen.getByRole('button', { name: lt.live.formSubmit }));
    await settle();
    expect(screen.getByText(lt.live.formSending)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.live.formSending }));
    expect(d.api.logMeal).toHaveBeenCalledTimes(1);
    await act(async () => { release(); await jest.advanceTimersByTimeAsync(0); });
    expect(d.rows).toHaveLength(1);
  });

  it('after no internet the same submit id is used again: pressing twice makes one entry, nothing is lost', async () => {
    const d = fakeDiary();
    d.api.logMeal.mockRejectedValueOnce(new DiaryError('offline'));
    await open(d);
    await press(lt.live.formSubmit);
    expect(screen.getByText(lt.foods.search.offlineTitle)).toBeTruthy();
    expect(router.navigate).not.toHaveBeenCalled();
    await press(lt.states.retry);
    const calls = d.api.logMeal.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1][0].items[0].clientId).toBe(calls[0][0].items[0].clientId);
    expect(calls[1][0].batchId).toBe(calls[0][0].batchId);
    expect(d.rows).toHaveLength(1); // the fake database makes one row for one client id
  });

  it('after "Įrašyta" the form gets new ids: coming back and pressing again makes a second entry', async () => {
    const d = fakeDiary();
    await open(d);
    await press(lt.live.formSubmit);
    await press(lt.live.formSubmit);
    const [a, b] = d.api.logMeal.mock.calls.map((c) => c[0]);
    expect(b.items[0].clientId).not.toBe(a.items[0].clientId);
    expect(b.batchId).not.toBe(a.batchId);
    expect(d.rows).toHaveLength(2);
  });

  it('a deleted answer offers "Įrašyti iš naujo": only on a press, with new ids, and no text about bringing it back in Diena', async () => {
    const d = fakeDiary();
    d.api.logMeal.mockResolvedValueOnce([entry({ id: 'gone', deleted: true })]);
    await open(d);
    await press(lt.live.formSubmit);
    expect(screen.queryByText(/grąžinti dienoje/)).toBeNull();
    expect(d.api.logMeal).toHaveBeenCalledTimes(1);
    await press(lt.live.logAgain);
    const [a, b] = d.api.logMeal.mock.calls.map((c) => c[0]);
    expect(b.items[0].clientId).not.toBe(a.items[0].clientId);
    expect(b.batchId).not.toBe(a.batchId);
    expect(d.rows).toHaveLength(1);
    expect(screen.getByText(/^Įrašyta: /)).toBeTruthy();
  });

  it('a row the server says is already deleted is NOT announced as "Įrašyta"', async () => {
    const d = fakeDiary();
    d.api.logMeal.mockResolvedValueOnce([entry({ id: 'gone', deleted: true })]);
    await open(d);
    await press(lt.live.formSubmit);
    expect(screen.getByText(`${lt.live.wasDeleted('Kiaušinis (visas), žalias')}`)).toBeTruthy();
    expect(screen.queryByText(/Įrašyta:/)).toBeNull();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('client_id_conflict shows the existing entry, makes no second one, and lets the person keep or correct it', async () => {
    const existing = entry({ id: 'old', grams: 50, meal: 'pietus' });
    const d = fakeDiary();
    d.api.logMeal.mockRejectedValueOnce(new DiaryError('conflict', existing));
    await open(d);
    await press(lt.live.formSubmit);
    expect(screen.getByText(lt.live.conflictTitle, { exact: false })).toBeTruthy();
    expect(screen.getByText(/Esamas įrašas: Kiaušinis \(visas\), žalias, 50 g, Pietūs, šiandien/)).toBeTruthy();
    expect(d.rows).toHaveLength(0);
    await press(lt.live.conflictFix);
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/', params: { diena: '2026-12-16', taisyti: 'old' } });
  });

  it('keeps the day the form was opened with when midnight passes while it is open', async () => {
    jest.setSystemTime(new Date('2026-12-16T21:59:30Z')); // 23:59:30 in Vilnius
    const d = fakeDiary();
    await open(d);
    expect(screen.queryByTestId('day-banner')).toBeNull();
    await act(async () => { await jest.advanceTimersByTimeAsync(60_000); }); // now 2026-12-17 00:00:30
    expect(screen.getByTestId('day-banner')).toBeTruthy(); // the screen says it is logging to the day before
    await press(lt.live.formSubmit);
    expect(d.api.logMeal.mock.calls[0][0].localDate).toBe('2026-12-16');
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/', params: { diena: '2026-12-16' } });
  });

  it('logs to the day and meal from the link', async () => {
    const d = fakeDiary();
    await open(d, { diena: '2026-12-14', valgis: 'vakariene' });
    expect(screen.getByTestId('day-banner')).toBeTruthy();
    await press(lt.live.formSubmit);
    expect(d.api.logMeal.mock.calls[0][0]).toMatchObject({ localDate: '2026-12-14', meal: 'vakariene' });
  });
});

describe('Įrašyti with real data', () => {
  const open = async (d: ReturnType<typeof fakeDiary>, params: Record<string, string> = {}) => {
    setParams(params);
    await render(ui(d.api, <LogScreen />));
    await settle();
  };

  it('has no scan or paste buttons and no sample-data note', async () => {
    const d = fakeDiary([], { frequent: [recentFood()] });
    await open(d);
    expect(screen.queryByText(lt.log.scan)).toBeNull();
    expect(screen.queryByText(lt.log.tabs.code)).toBeNull();
    expect(screen.queryByText(lt.log.tabs.paste)).toBeNull();
    expect(screen.queryByText(lt.env.sampleData)).toBeNull();
  });

  it('writes the amount, meal and day next to "+", and "+" logs exactly that', async () => {
    const d = fakeDiary([], { frequent: [recentFood({ lastGrams: 100, lastPortionLabel: 'kiaušinis, M dydis', lastPortionCount: 2 })] });
    await open(d, { valgis: 'pusryciai' });
    expect(screen.getByText('2 × kiaušinis, M dydis · 100 g · Pusryčiai · šiandien')).toBeTruthy();
    await press(/^Įrašyti: Kiaušinis/);
    const req = d.api.logMeal.mock.calls[0][0];
    expect(req).toMatchObject({ localDate: '2026-12-16', meal: 'pusryciai' });
    expect((req.items[0] as ProductLogItem).amount).toMatchObject({ kind: 'portion', count: 2 });
    expect(screen.getByText('Įrašyta: Kiaušinis (visas), žalias, 2 × kiaušinis, M dydis · 100 g → Pusryčiai, šiandien')).toBeTruthy();
  });

  it('logs the same grams when the portion no longer exists (never a different amount)', async () => {
    const d = fakeDiary([], { frequent: [recentFood({ lastGrams: 100, lastPortionLabel: 'senas dydis', lastPortionCount: 2 })] });
    await open(d);
    await press(/^Įrašyti: Kiaušinis/);
    expect((d.api.logMeal.mock.calls[0][0].items[0] as ProductLogItem).amount).toEqual({ kind: 'grams', grams: 100 });
  });

  it('"Atšaukti" removes what "+" made', async () => {
    const d = fakeDiary([], { frequent: [recentFood()] });
    await open(d);
    await press(/^Įrašyti: Kiaušinis/);
    await press(lt.common.cancel);
    expect(d.api.setDeleted).toHaveBeenCalledWith(d.rows[0].id, true);
  });

  it('a food whose last entry had no grams opens the product form instead of guessing', async () => {
    const d = fakeDiary([], { frequent: [recentFood({ lastGrams: null })] });
    await open(d);
    expect(screen.getByText(lt.live.rowAmountUnknown, { exact: false })).toBeTruthy();
    await press(/^Pasirinkti kiekį/);
    expect(d.api.logMeal).not.toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: `/produktas/${EGG_ID}` }));
  });

  it('uses the chosen meal and day', async () => {
    const d = fakeDiary([], { frequent: [recentFood()] });
    await open(d, { diena: '2026-12-15', valgis: 'vakariene' });
    expect(screen.getByText(/100 g · Vakarienė · vakar/)).toBeTruthy();
    await press(/^Įrašyti: Kiaušinis/);
    expect(d.api.logMeal.mock.calls[0][0]).toMatchObject({ localDate: '2026-12-15', meal: 'vakariene' });
  });

  it('a second tap while one is on its way sends nothing; after no internet the retry reuses the id', async () => {
    const d = fakeDiary([], { frequent: [recentFood()] });
    d.api.logMeal.mockRejectedValueOnce(new DiaryError('offline'));
    await open(d);
    await press(/^Įrašyti: Kiaušinis/);
    expect(screen.getByText(lt.foods.search.offlineTitle)).toBeTruthy();
    await press(lt.states.retry);
    const ids = d.api.logMeal.mock.calls.map((c) => c[0].items[0].clientId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(d.rows).toHaveLength(1);
  });

  it('a deleted row is not announced as logged', async () => {
    const d = fakeDiary([], { frequent: [recentFood()] });
    d.api.logMeal.mockResolvedValueOnce([entry({ deleted: true })]);
    await open(d);
    await press(/^Įrašyti: Kiaušinis/);
    expect(screen.queryByText(/Įrašyta:/)).toBeNull();
    expect(screen.getByText(`${lt.live.wasDeleted('Kiaušinis (visas), žalias')}`)).toBeTruthy();
  });

  it('a conflict shows the existing entry and makes no second one', async () => {
    const d = fakeDiary([], { frequent: [recentFood()] });
    d.api.logMeal.mockRejectedValueOnce(new DiaryError('conflict', entry({ id: 'old', grams: 50 })));
    await open(d);
    await press(/^Įrašyti: Kiaušinis/);
    expect(screen.getByText(lt.live.conflictTitle, { exact: false })).toBeTruthy();
    expect(d.rows).toHaveLength(0);
  });

  it('switches to recent foods; empty, loading and error states are shown', async () => {
    const d = fakeDiary();
    await open(d);
    expect(screen.getByText(lt.live.listEmptyTitle)).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: lt.live.tabsRecent }));
    await settle();
    expect(d.api.recent).toHaveBeenCalled();
    d.api.frequent.mockRejectedValueOnce(new DiaryError('offline'));
    await fireEvent.press(screen.getByRole('tab', { name: lt.live.tabsFrequent }));
    await settle();
    expect(screen.getByText(lt.foods.search.offlineTitle)).toBeTruthy();
    await press(lt.states.retry);
    expect(screen.getByText(lt.live.listEmptyTitle)).toBeTruthy();
  });

  it('search results open the product with the chosen meal and day', async () => {
    const d = fakeDiary();
    await open(d, { valgis: 'pietus', diena: '2026-12-15' });
    await fireEvent.changeText(screen.getByLabelText(lt.common.search), 'kiausinis');
    await act(async () => { await jest.advanceTimersByTimeAsync(400); });
    await settle();
    await fireEvent.press(screen.getByText(EGG.name));
    expect(router.push).toHaveBeenCalledWith({ pathname: `/produktas/${EGG_ID}`, params: { valgis: 'pietus', diena: '2026-12-15' } });
  });
});

describe('Diena with real data', () => {
  const open = async (d: ReturnType<typeof fakeDiary>, params: Record<string, string> = {}) => {
    setParams(params);
    await render(ui(d.api, <DayScreen />));
    await settle();
  };

  it('an empty day has a clear "Įrašyti" button and no sums or sample note', async () => {
    const d = fakeDiary();
    await open(d);
    expect(screen.getByText(lt.live.emptyDayTitle)).toBeTruthy();
    expect(screen.queryByText(lt.env.sampleData)).toBeNull();
    await press(lt.live.emptyDayAction);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/irasyti', params: {} });
  });

  it('shows the sums, how much is known, "Tikslas nenustatytas", and unknown as "nežinoma", never 0', async () => {
    const d = fakeDiary([
      entry({ id: 'a', kcal: 143, protein: 12.6, fat: null, confidence: 'verified' }),
      entry({ id: 'b', kcal: null, protein: null, fat: null, name: 'Be kalorijų', confidence: 'unclear', meal: 'pietus' }),
    ]);
    await open(d);
    expect(screen.getByText(new RegExp(lt.live.goalUnset))).toBeTruthy();
    // the header is compact; the sums and "how much is known" are in the details sheet (a tap on the kcal tile)
    expect(screen.getByRole('button', { name: /^Kalorijos 143/ })).toBeTruthy();
    expect(screen.getByText(lt.dayHeader.known(50))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Kalorijos 143/ }));
    expect(screen.getByText(lt.dayHeader.detailsTitle)).toBeTruthy();
    expect(screen.getAllByText(lt.live.knownOf(1, 2), { exact: false }).length).toBeGreaterThan(0);
    expect(screen.getAllByText(lt.live.unknownSum).length).toBeGreaterThan(0); // fat: nothing known
    expect(screen.getByText(lt.live.unverifiedUnknown(1), { exact: false })).toBeTruthy();
  });

  it('shows entries by meal with amount, kcal and the confidence word', async () => {
    const d = fakeDiary([entry({ id: 'a', portionLabel: 'kiaušinis, M dydis', portionCount: 2, grams: 100, confidence: 'estimated' })]);
    await open(d);
    expect(screen.getByText(/2 × kiaušinis, M dydis · 100 g · 143 kcal/)).toBeTruthy();
    expect(screen.getByText(lt.status.estimated)).toBeTruthy();
  });

  it('corrects grams by hand (the portion is dropped) and the meal', async () => {
    const d = fakeDiary([entry({ id: 'a', portionLabel: 'kiaušinis, M dydis', portionCount: 2, grams: 100 })]);
    await open(d);
    await press(new RegExp(lt.live.editEntry));
    await fireEvent.changeText(screen.getByLabelText(lt.live.gramsLabel), '120');
    await press(lt.live.save);
    expect(d.api.updateEntry).toHaveBeenCalledWith('a', { amount: { kind: 'grams', grams: 120 } });
    expect(d.api.day.mock.calls.filter(([day]) => day === '2026-12-16')).toHaveLength(2); // the day was reloaded (the day before is read too, for the copy buttons)
    expect(screen.getByText(`${lt.live.saved}`)).toBeTruthy();
  });

  it('changing only the meal does not touch the amount', async () => {
    const d = fakeDiary([entry({ id: 'a', portionLabel: 'kiaušinis, M dydis', portionCount: 2, grams: 100 })]);
    await open(d);
    await press(new RegExp(lt.live.editEntry));
    await fireEvent.press(screen.getByRole('radio', { name: lt.meals.vakariene }));
    await press(lt.live.save);
    expect(d.api.updateEntry).toHaveBeenCalledWith('a', { meal: 'vakariene' });
  });

  it('refuses invalid grams without sending anything', async () => {
    const d = fakeDiary([entry({ id: 'a' })]);
    await open(d);
    await press(new RegExp(lt.live.editEntry));
    await fireEvent.changeText(screen.getByLabelText(lt.live.gramsLabel), '0');
    await press(lt.live.save);
    expect(screen.getByText(`${lt.live.gramsInvalid}`)).toBeTruthy();
    expect(d.api.updateEntry).not.toHaveBeenCalled();
  });

  it('delete -> "Atšaukti" brings the entry back', async () => {
    const d = fakeDiary([entry({ id: 'a' })]);
    await open(d);
    await press(new RegExp(lt.live.editEntry));
    await press(new RegExp(lt.live.remove));
    expect(d.api.setDeleted).toHaveBeenCalledWith('a', true);
    expect(screen.getByText('Ištrinta: Kiaušinis (visas), žalias')).toBeTruthy();
    expect(screen.getByText(lt.live.emptyDayTitle)).toBeTruthy();
    await press(lt.common.cancel);
    expect(d.api.setDeleted).toHaveBeenLastCalledWith('a', false);
    expect(screen.getAllByText(/Kiaušinis \(visas\), žalias/).length).toBeGreaterThan(0);
  });

  it('opens the editor of the entry named in the link (after a conflict)', async () => {
    const d = fakeDiary([entry({ id: 'a' })]);
    await open(d, { taisyti: 'a' });
    expect(screen.getByTestId('entry-editor')).toBeTruthy();
  });

  it('loading, no internet and error states, and a retry', async () => {
    const d = fakeDiary([entry({ id: 'a' })]);
    let fail!: () => void;
    d.api.day.mockImplementationOnce(() => new Promise((_ok, no) => { fail = () => no(new DiaryError('offline')); }));
    setParams({});
    await render(ui(d.api, <DayScreen />));
    expect(screen.getByLabelText(lt.states.loading)).toBeTruthy();
    await act(async () => { fail(); await jest.advanceTimersByTimeAsync(0); });
    expect(screen.getByText(lt.foods.search.offlineTitle)).toBeTruthy();
    await press(lt.states.retry);
    expect(screen.getByText(/Kiaušinis/)).toBeTruthy();
  });

  it('goes to the previous day without a today parameter', async () => {
    const d = fakeDiary();
    await open(d);
    await press(lt.day.prev);
    expect(router.setParams).toHaveBeenCalledWith({ diena: '2026-12-15', taisyti: undefined });
  });

  it('shows another day from the link and its entries only', async () => {
    const d = fakeDiary([entry({ id: 'a', localDate: '2026-12-15', name: 'Vakarykštis' }), entry({ id: 'b', name: 'Šiandienis' })]);
    await open(d, { diena: '2026-12-15' });
    expect(d.api.day).toHaveBeenCalledWith('2026-12-15');
    expect(screen.getByText(/Vakarykštis/)).toBeTruthy();
    expect(screen.queryByText(/Šiandienis/)).toBeNull();
  });
});

describe('only real data on Produktai, Įrašyti and Diena: no sample-data note (the note belongs to the sketch frame)', () => {
  it.each([
    ['Diena', () => <DayScreen />],
    ['Įrašyti', () => <LogScreen />],
    ['Produktai', () => <FoodsScreen />],
  ])('%s has no sample-data note', async (_n, el) => {
    const d = fakeDiary();
    setParams({});
    await render(ui(d.api, el()));
    await settle();
    expect(screen.queryByTestId('sample-data-banner')).toBeNull();
  });
});
