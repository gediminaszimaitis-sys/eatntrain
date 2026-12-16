import { fireEvent, render, screen } from '@testing-library/react-native';

import ProductScreen from '../../app/produktas/[id]';
import { lt } from '@/i18n/lt';
import { store } from '@/mock/store';

import { Confirmation, resetTestWorld, router, setParams, TODAY, YESTERDAY } from '@/test-utils/helpers';

beforeEach(resetTestWorld);

const open = (params: Record<string, string>) => {
  setParams(params);
  return render(
    <>
      <ProductScreen />
      <Confirmation />
    </>,
  );
};
const grams = () => screen.getByLabelText(lt.product.grams);

describe('Product: new entry', () => {
  it('starts with the usual amount and scales values with typed grams', async () => {
    await open({ id: 'obuolys' });
    expect(grams().props.value).toBe('180');
    await fireEvent.changeText(grams(), '200,5');
    expect(screen.getByText(/^104 kcal$/)).toBeTruthy();
  });

  it('shows "nežinoma" (not 0) for an unknown value', async () => {
    await open({ id: 'cepelinai' });
    expect(screen.getByText(lt.common.unknown)).toBeTruthy();
    expect(screen.getByText(lt.product.unknownNote)).toBeTruthy();
  });

  it('keeps the log button pinned in the footer and disables it for bad grams', async () => {
    await open({ id: 'juoda-duona' });
    expect(screen.getByTestId('screen-footer')).toBeTruthy();
    const button = screen.getByRole('button', { name: /Įrašyti į dieną/ });
    expect(button).toBeEnabled();
    await fireEvent.changeText(grams(), '');
    expect(button).toBeDisabled();
    expect(screen.getByText(`⚠ ${lt.product.gramsInvalid}`)).toBeTruthy();
    await fireEvent.changeText(grams(), '6000');
    expect(screen.getByText(`⚠ ${lt.product.gramsTooLarge}`)).toBeTruthy();
  });

  it('steps by 10 g and picks a portion', async () => {
    await open({ id: 'juoda-duona' });
    await fireEvent.press(screen.getByLabelText(lt.product.plus10));
    expect(grams().props.value).toBe('70');
    await fireEvent.press(screen.getByRole('radio', { name: /riekė 30 g/ }));
    expect(grams().props.value).toBe('30');
  });

  it('"Atgal" goes to the previous screen when there is one', async () => {
    await open({ id: 'juoda-duona' });
    await fireEvent.press(screen.getByLabelText(lt.common.back));
    expect(router.back).toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('"Atgal" goes to Produktai when opened directly', async () => {
    router.canGoBack.mockReturnValue(false);
    await open({ id: 'juoda-duona' });
    await fireEvent.press(screen.getByLabelText(lt.common.back));
    expect(router.replace).toHaveBeenCalledWith('/produktai');
  });

  it('shows a not-found state for an unknown id', async () => {
    await open({ id: 'nera-tokio' });
    expect(screen.getByText(lt.product.notFoundTitle)).toBeTruthy();
  });

  it('logs to today and the meal, with "Įrašyta" and a working "Atšaukti"', async () => {
    const before = store.entriesOn(TODAY).length;
    await open({ id: 'juoda-duona', valgis: 'pietus' });
    await fireEvent.changeText(grams(), '90');
    await fireEvent.press(screen.getByRole('button', { name: /Įrašyti į dieną/ }));
    expect(store.entriesOn(TODAY)).toHaveLength(before + 1);
    expect(store.entriesOn(TODAY).at(-1)).toMatchObject({ foodId: 'juoda-duona', grams: 90, meal: 'pietus' });
    expect(screen.getByText(/Įrašyta: Juoda duona, 90 g → Pietūs/)).toBeTruthy();
    await fireEvent.press(screen.getByText(lt.common.cancel));
    expect(store.entriesOn(TODAY)).toHaveLength(before);
  });

  it('shows and uses the day when it is not today', async () => {
    const yesterday = store.entriesOn(YESTERDAY).length;
    await open({ id: 'obuolys', valgis: 'pietus', diena: YESTERDAY });
    expect(screen.getByText('Įrašoma į: Vakar · antradienis, gruodžio 15 d.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /Įrašyti į dieną/ }));
    expect(store.entriesOn(YESTERDAY)).toHaveLength(yesterday + 1);
  });

  it('shows no day banner for today', async () => {
    await open({ id: 'obuolys' });
    expect(screen.queryByTestId('day-banner')).toBeNull();
  });
});

describe('Product: editing an entry', () => {
  const banana = () => store.entriesOn(TODAY).find((e) => e.foodId === 'bananas')!;

  it('opens with the entry grams and meal, and "Išsaugoti" and "Ištrinti" instead of "Įrašyti į dieną"', async () => {
    await open({ id: 'bananas', irasas: banana().id });
    expect(grams().props.value).toBe('120');
    expect(screen.getByText(lt.product.editing)).toBeTruthy();
    const picked = screen.getByRole('radio', { name: new RegExp(lt.meals.pusryciai) });
    expect(picked.props['aria-selected'] ?? picked.props.accessibilityState?.selected).toBe(true);
    expect(screen.getByRole('button', { name: new RegExp(lt.product.save) })).toBeTruthy();
    expect(screen.getByRole('button', { name: new RegExp(lt.product.remove) })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Įrašyti į dieną/ })).toBeNull();
  });

  it('opens an entry from another day and shows that day', async () => {
    const e = store.entriesOn(YESTERDAY).find((x) => x.foodId === 'lasisa-kepta')!;
    await open({ id: 'lasisa-kepta', irasas: e.id, diena: YESTERDAY });
    expect(grams().props.value).toBe('150');
    expect(screen.getByText('Taisomas įrašas: Vakar · antradienis, gruodžio 15 d.')).toBeTruthy();
  });

  it('saves new grams and meal, then goes back', async () => {
    const e = banana();
    await open({ id: 'bananas', irasas: e.id });
    await fireEvent.changeText(grams(), '150');
    await fireEvent.press(screen.getByRole('radio', { name: /Vakarienė/ }));
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(lt.product.save) }));
    expect(store.findEntry(TODAY, e.id)).toMatchObject({ grams: 150, meal: 'vakariene' });
    expect(router.back).toHaveBeenCalled();
  });

  it('does not save invalid grams', async () => {
    await open({ id: 'bananas', irasas: banana().id });
    await fireEvent.changeText(grams(), '0');
    expect(screen.getByRole('button', { name: new RegExp(lt.product.save) })).toBeDisabled();
  });

  it('deletes the entry, goes back and offers "Atšaukti" that restores it in the same place', async () => {
    const e = banana();
    const order = store.entriesOn(TODAY).map((x) => x.id);
    await open({ id: 'bananas', irasas: e.id });
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(lt.product.remove) }));
    expect(store.findEntry(TODAY, e.id)).toBeUndefined();
    expect(router.back).toHaveBeenCalled();
    expect(screen.getByText(/Ištrinta: Bananas/)).toBeTruthy();
    await fireEvent.press(screen.getByText(lt.common.cancel));
    expect(store.entriesOn(TODAY).map((x) => x.id)).toEqual(order);
  });

  it('keeps showing the product while closing after a delete (no "not found" flash)', async () => {
    await open({ id: 'bananas', irasas: banana().id });
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(lt.product.remove) }));
    expect(screen.queryByText(lt.product.entryNotFoundTitle)).toBeNull();
  });

  it('shows "not found" for an entry that does not exist', async () => {
    await open({ id: 'bananas', irasas: 'nera' });
    expect(screen.getByText(lt.product.entryNotFoundTitle)).toBeTruthy();
  });
});

describe('Product: "Keisti į šiandien"', () => {
  it('is offered for a new entry on a past day and clears the day from the link', async () => {
    await open({ id: 'obuolys', diena: YESTERDAY });
    await fireEvent.press(screen.getByRole('button', { name: lt.log.switchToToday }));
    expect(router.setParams).toHaveBeenCalledWith({ diena: undefined });
  });

  it('is not offered while editing an existing entry', async () => {
    const entry = store.entriesOn(YESTERDAY)[0];
    await open({ id: entry.foodId, irasas: entry.id, diena: YESTERDAY });
    expect(screen.queryByRole('button', { name: lt.log.switchToToday })).toBeNull();
  });
});
