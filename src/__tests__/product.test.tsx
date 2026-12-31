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
    expect(screen.getByText(`${lt.product.gramsInvalid}`)).toBeTruthy();
    await fireEvent.changeText(grams(), '6000');
    expect(screen.getByText(`${lt.product.gramsTooLarge}`)).toBeTruthy();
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

describe('Product: "Keisti į šiandien"', () => {
  it('is offered for a new entry on a past day and clears the day from the link', async () => {
    await open({ id: 'obuolys', diena: YESTERDAY });
    await fireEvent.press(screen.getByRole('button', { name: lt.log.switchToToday }));
    expect(router.setParams).toHaveBeenCalledWith({ diena: undefined });
  });
});
