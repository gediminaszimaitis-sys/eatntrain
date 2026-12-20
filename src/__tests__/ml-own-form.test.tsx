import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { emptyText, toOwnFood, type OwnFoodRow } from '@/domain/own-food';
import { OwnFoodForm } from '@/features/own-foods/own-food-form';
import { lt } from '@/i18n/lt';
import { resetTestWorld } from '@/test-utils/helpers';

const row = (over: Partial<OwnFoodRow> = {}): OwnFoodRow => ({
  id: '22222222-2222-4222-8222-222222222222', name: 'Cola', brand: null, verification: 'unverified', value_origin: 'label', form: null, barcode: '5449000000996', basis: 'g', package_ml: null, serving_ml: null,
  label_checked_at: null, kcal_per100: 42, protein_g_per100: 0, fat_g_per100: 0, carbs_g_per100: 10.6, fiber_g_per100: null, sugar_g_per100: 10.6, sat_fat_g_per100: null, salt_g_per100: null, extra_nutrients: {}, deleted_at: null, ...over,
});
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const typeInto = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const button = (name: string) => screen.queryByRole('button', { name }) ?? screen.getByRole('button', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
const press = async (name: string) => { await fireEvent.press(button(name)); await settle(); };

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-20T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

const startMl = (over = {}) => ({ name: 'Cola', brand: '', text: { ...emptyText(), kcal: '42', carbs: '10,6' }, origin: 'label' as const, form: null, tick: false, unit: 'ml' as const, ...over });

async function form(props: Partial<Parameters<typeof OwnFoodForm>[0]> = {}) {
  const onSave = jest.fn().mockResolvedValue(undefined);
  await render(<OwnFoodForm title="t" start={startMl()} existing={[]} editing={null} allowGuessOrigin={false} onSave={onSave} onBack={jest.fn()} {...props} />);
  return { onSave };
}

describe('the product form for a drink', () => {
  it('says the values are per 100 ml and saves the product with the unit ml and its package size', async () => {
    const { onSave } = await form();
    expect(screen.getByText(lt.own.valuesTitleMl)).toBeTruthy();
    await typeInto(lt.own.packageMlLabel, '330');
    await press(lt.own.save);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ basis: 'ml', packageMl: 330 }), null, true);
  });

  it('a food is saved with the unit g and no ml fields', async () => {
    const { onSave } = await form({ start: startMl({ unit: 'g' }) });
    expect(screen.queryByLabelText(lt.own.packageMlLabel)).toBeNull();
    await press(lt.own.save);
    const input = onSave.mock.calls[0][0];
    expect(input.basis).toBe('g');
    expect(input).not.toHaveProperty('packageMl');
  });

  it('alcohol % vol becomes grams per 100 ml, and the formula is shown', async () => {
    const { onSave } = await form();
    await typeInto(lt.own.abvLabel, '40');
    expect((screen.getByLabelText(lt.own.fields.alcohol).props as { value: string }).value).toBe('31,56');
    expect(screen.getByText(lt.own.abvFormula('40', '31,56'))).toBeTruthy();
    await press(lt.own.save);
    expect(onSave.mock.calls[0][0].values.alcohol).toBe(31.56);
  });

  it('refuses a nonsense package size and a nonsense strength without saving', async () => {
    const { onSave } = await form();
    await typeInto(lt.own.packageMlLabel, 'abc');
    await press(lt.own.save);
    expect(screen.getByText('⚠ ' + lt.own.packageMlInvalid)).toBeTruthy();
    await typeInto(lt.own.abvLabel, '150');
    expect(screen.getByText('⚠ ' + lt.own.abvInvalid)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('editing keeps the product unit: the form shows ml for an ml product whatever the draft says', async () => {
    const editing = toOwnFood(row({ basis: 'ml', package_ml: 330 }));
    await form({ editing, start: startMl({ unit: undefined }) });
    expect(screen.getByText(lt.own.valuesTitleMl)).toBeTruthy();
    expect((screen.getByLabelText(lt.own.packageMlLabel).props as { value: string }).value).toBe('330');
  });
});

describe('same name, other unit: "Sukurti 100 ml versiją"', () => {
  const old = toOwnFood(row()); // a 100 g Cola with a barcode

  it('does NOT offer to update the existing product (its unit never changes); offers a new 100 ml one', async () => {
    const { onSave } = await form({ existing: [old] });
    await press(lt.own.save);
    expect(screen.getByText(lt.own.versionTitle('Cola', '100 g'))).toBeTruthy();
    expect(screen.queryByText(lt.own.sameUpdate)).toBeNull();
    expect(screen.getByText(lt.own.versionCreateMl)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('asks whether to move the old code; "Sukurti ir perkelti kodą" saves with the old product as the source (one operation)', async () => {
    const { onSave } = await form({ existing: [old] });
    await press(lt.own.save);
    await press(lt.own.versionCreateMl);
    expect(screen.getByText(/Senas produktas turi brūkšninį kodą/)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
    await press(lt.own.moveCodeYes);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ basis: 'ml' }), null, true, old.id);
  });

  it('"Sukurti be kodo": the new product is made without the code, the old one keeps it', async () => {
    const { onSave } = await form({ existing: [old], scannedCode: '5449000000996' });
    await press(lt.own.save);
    await press(lt.own.versionCreateMl);
    await press(lt.own.moveCodeNo);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ basis: 'ml' }), null, false);
  });

  it('an old product without a code: no question, a plain new product', async () => {
    const noCode = toOwnFood(row({ barcode: null }));
    const { onSave } = await form({ existing: [noCode] });
    await press(lt.own.save);
    await press(lt.own.versionCreateMl);
    expect(screen.queryByText(lt.own.moveCodeHint)).toBeNull();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ basis: 'ml' }), null, true);
  });

  it('a failed move says the code stayed with the old product', async () => {
    const onSave = jest.fn().mockRejectedValue(new Error('x'));
    await render(<OwnFoodForm title="t" start={startMl()} existing={[old]} editing={null} allowGuessOrigin={false} onSave={onSave} onBack={jest.fn()} />);
    await press(lt.own.save);
    await press(lt.own.versionCreateMl);
    await press(lt.own.moveCodeYes);
    expect(screen.getByText('⚠ ' + lt.own.moveCodeFailed)).toBeTruthy();
  });

  it('the same name in the SAME unit still offers the update', async () => {
    await form({ existing: [toOwnFood(row({ basis: 'ml' }))] });
    await press(lt.own.save);
    expect(screen.getByText(lt.own.sameUpdate)).toBeTruthy();
    expect(screen.queryByText(lt.own.versionCreateMl)).toBeNull();
  });
});
