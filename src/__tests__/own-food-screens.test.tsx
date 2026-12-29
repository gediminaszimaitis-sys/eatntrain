import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { OwnFoodsError, type OwnFoodsApi } from '@/data/own-foods';
import type { PhotoApi } from '@/data/photo';
import { emptyText, toOwnFood, type LabelResult, type OwnFood, type OwnFoodRow } from '@/domain/own-food';
import { OwnFoodForm } from '@/features/own-foods/own-food-form';
import { OwnFoodScreen } from '@/features/own-foods/own-food-screen';
import { lt } from '@/i18n/lt';
import { fakeDiary } from '@/test-utils/fake-diary';
import { Confirmation, resetTestWorld, router, setParams } from '@/test-utils/helpers';

jest.mock('@/features/photo/prepare-image', () => ({
  pickPhoto: jest.fn(async () => ({ size: 10 })),
  prepareLabelImage: jest.fn(async () => ({ base64: 'AAAA', mediaType: 'image/jpeg', width: 10, height: 10, bytes: 4, dataUrl: 'data:image/jpeg;base64,AAAA' })),
  prepareImage: jest.fn(),
  PrepareError: class PrepareError extends Error { kind = 'unreadable'; },
}));
jest.mock('@/features/photo/consent', () => ({ hasConsent: () => true, giveConsent: jest.fn() }));

const row = (over: Partial<OwnFoodRow> = {}): OwnFoodRow => ({
  id: '22222222-2222-4222-8222-222222222222', name: 'Mano jogurtas', brand: null, verification: 'unverified', value_origin: 'label', form: null, label_checked_at: null,
  kcal_per100: 60, protein_g_per100: 4, fat_g_per100: 3, carbs_g_per100: 5, fiber_g_per100: null, sugar_g_per100: 4, sat_fat_g_per100: 2, salt_g_per100: 0.1, extra_nutrients: {}, deleted_at: null, ...over,
});

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const typeInto = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
// buttons with an icon have an empty icon text in front of their name: fall back to a partial match
const button = (name: string) => screen.queryByRole('button', { name }) ?? screen.getByRole('button', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
const press = async (name: string) => { await fireEvent.press(button(name)); await settle(); };

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-16T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

const startOf = (over = {}) => ({ name: 'Jogurtas', brand: '', text: { ...emptyText(), kcal: '60', protein: '4', fat: '3', carbs: '5' }, origin: 'label' as const, form: null, tick: false, ...over });

async function form(props: Partial<Parameters<typeof OwnFoodForm>[0]> = {}) {
  const onSave = jest.fn().mockResolvedValue(undefined);
  const onBack = jest.fn();
  await render(<OwnFoodForm title="t" start={startOf()} existing={[]} editing={null} allowGuessOrigin={false} onSave={onSave} onBack={onBack} {...props} />);
  return { onSave, onBack };
}

describe('the product form', () => {
  it('"Patikrinau pagal etiketę" is NOT ticked beforehand, even for label values', async () => {
    await form();
    expect(screen.getByRole('checkbox', { name: lt.own.tick }).props.accessibilityState.checked).toBe(false);
  });

  it('changing a value takes the tick away again', async () => {
    await form({ start: startOf({ tick: true }) });
    expect(screen.getByRole('checkbox', { name: lt.own.tick }).props.accessibilityState.checked).toBe(true);
    await typeInto(lt.own.fields.protein, '5');
    expect(screen.getByRole('checkbox', { name: lt.own.tick }).props.accessibilityState.checked).toBe(false);
  });

  it('values that are not from a label cannot be ticked', async () => {
    await form({ start: startOf({ origin: 'manual' }) });
    expect(screen.getByRole('checkbox', { name: lt.own.tick }).props.accessibilityState.disabled).toBe(true);
  });

  it('what the database would refuse blocks saving and says why next to the field', async () => {
    const { onSave } = await form({ start: startOf({ text: { ...emptyText(), kcal: '60', carbs: '5', sugar: '9' } }) });
    await press(lt.own.save);
    expect(screen.getByText(lt.own.problem.sugarOverCarbs)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('only warns (still saveable) when kcal do not fit the macros, and when sugar is above carbohydrates by a hair', async () => {
    const { onSave } = await form({ start: startOf({ text: { ...emptyText(), kcal: '300', protein: '4', fat: '3', carbs: '5' } }) });
    expect(screen.getByText(lt.own.warn.title, { exact: false })).toBeTruthy();
    await press(lt.own.save);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('shows no warning for a normal product (fibre and alcohol taken into account)', async () => {
    await form({ start: startOf({ text: { ...emptyText(), kcal: '250', protein: '8', fat: '2', carbs: '40', fiber: '8' } }) });
    expect(screen.queryByText(lt.own.warn.title, { exact: false })).toBeNull();
  });

  describe('the check of numbers read from a label', () => {
    // sugar 5,5 over carbs 5 by 0,5: above the 0,1 g rounding slack, but not a hard problem for the database (that starts above 0,5)
    const SOFT = { ...emptyText(), kcal: '60', protein: '4', fat: '0,5', carbs: '5', sugar: '5,4' };
    const JACOBS_TEXT = { ...emptyText(), kcal: '441,4', protein: '7,7', fat: '25', carbs: '74', sugar: '63', satFat: '15' };

    it('the Jacobs numbers (106,7 g) are marked at once: notice, marked fields, and saving is refused', async () => {
      const { onSave } = await form({ start: startOf({ text: JACOBS_TEXT }), kj: 1847 });
      expect(screen.getByTestId('label-check')).toBeTruthy();
      expect(screen.getByText(lt.own.check.macros('106,7', 'g'))).toBeTruthy();
      // fat, carbs and protein carry the mark text; sugar and saturates (fine) do not
      expect(screen.getAllByText(lt.own.check.fieldMark)).toHaveLength(3 + 1); // three fields + the notice title
      await press(lt.own.save);
      expect(onSave).not.toHaveBeenCalled();
    });

    it('correcting the fat to 15 g clears the notice and the marks, and saving works', async () => {
      const { onSave } = await form({ start: startOf({ text: JACOBS_TEXT }), kj: 1847 });
      await typeInto(lt.own.fields.fat, '15');
      expect(screen.queryByTestId('label-check')).toBeNull();
      expect(screen.queryByText(lt.own.check.fieldMark)).toBeNull();
      expect(screen.queryByText(lt.own.warn.title, { exact: false })).toBeNull(); // 462 kcal against 441 kJ: no warning either
      await press(lt.own.save);
      expect(onSave).toHaveBeenCalledTimes(1);
    });

    it('a soft error (sugar above carbohydrate by a hair) needs the person to tick that all was checked', async () => {
      const { onSave } = await form({ start: startOf({ text: SOFT }) });
      expect(screen.getByText(lt.own.check.sugar)).toBeTruthy();
      await press(lt.own.save);
      expect(screen.getByText(lt.own.check.needConfirm)).toBeTruthy();
      expect(onSave).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('checkbox', { name: lt.own.check.confirm }));
      await press(lt.own.save);
      expect(onSave).toHaveBeenCalledTimes(1);
    });

    it('changing a number takes the tick away again', async () => {
      await form({ start: startOf({ text: SOFT }) });
      await fireEvent.press(screen.getByRole('checkbox', { name: lt.own.check.confirm }));
      expect(screen.getByRole('checkbox', { name: lt.own.check.confirm }).props.accessibilityState.checked).toBe(true);
      await typeInto(lt.own.fields.protein, '4,1');
      expect(screen.getByRole('checkbox', { name: lt.own.check.confirm }).props.accessibilityState.checked).toBe(false);
    });

    it('kcal and kJ that disagree only warn, and a correct label shows nothing', async () => {
      const { onSave } = await form({ start: startOf({ text: { ...emptyText(), kcal: '300', protein: '4', fat: '3', carbs: '5' } }), kj: 251 });
      expect(screen.getByText(lt.own.check.kj('300', '251', '60'))).toBeTruthy();
      expect(screen.queryByTestId('label-check')).toBeNull();
      await press(lt.own.save);
      expect(onSave).toHaveBeenCalledTimes(1);
    });

    it('a correct label has no notice, no mark and no tick box', async () => {
      await form({ start: startOf({ text: { ...emptyText(), kcal: '441,4', protein: '7,7', fat: '15', carbs: '74', sugar: '63', satFat: '9' } }), kj: 1847 });
      expect(screen.queryByTestId('label-check')).toBeNull();
      expect(screen.queryByText(lt.own.check.fieldMark)).toBeNull();
      expect(screen.queryByRole('checkbox', { name: lt.own.check.confirm })).toBeNull();
      expect(screen.queryByText(lt.own.warn.title, { exact: false })).toBeNull();
    });

    it('values typed by hand (not from a label) are not held back by the check', async () => {
      const { onSave } = await form({ start: startOf({ origin: 'manual', text: SOFT }) });
      expect(screen.queryByTestId('label-check')).toBeNull();
      await press(lt.own.save);
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });

  it('a double tap on "Išsaugoti" sends once', async () => {
    let finish: () => void = () => undefined;
    const onSave = jest.fn(() => new Promise<void>((ok) => { finish = ok; }));
    await form({ onSave });
    const button = screen.getByRole('button', { name: lt.own.save });
    await fireEvent.press(button);
    await fireEvent.press(screen.getByRole('button', { name: lt.own.saving }));
    expect(onSave).toHaveBeenCalledTimes(1);
    finish();
    await settle();
  });

  it('"Atgal" with typed data asks first; without changes it just leaves', async () => {
    const a = await form();
    await press(lt.common.back);
    expect(a.onBack).toHaveBeenCalledTimes(1);
  });

  it('a new product from a label that is not saved yet: "Atgal" asks even before any edit (the reading was paid for)', async () => {
    const { onBack } = await form({ unsaved: true });
    await press(lt.common.back);
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.getByText(lt.own.leaveTitle)).toBeTruthy();
  });

  it('"Atgal" after typing does not throw the data away without asking', async () => {
    const { onBack } = await form();
    await typeInto(lt.own.name, 'Kitas');
    await press(lt.common.back);
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.getByText(lt.own.leaveTitle)).toBeTruthy();
    await press(lt.own.leaveStay);
    expect(screen.queryByText(lt.own.leaveTitle)).toBeNull();
    expect((screen.getByLabelText(lt.own.name).props as { value: string }).value).toBe('Kitas');
    await press(lt.common.back);
    await press(lt.own.leaveGo);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('the same name already exists: offers to update it, and updates THAT product', async () => {
    const existing = toOwnFood(row({ name: 'JOGURTAS' }));
    const { onSave } = await form({ existing: [existing] });
    await press(lt.own.save);
    expect(screen.getByText(lt.own.sameTitle)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
    await press(lt.own.sameUpdate);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: 'Jogurtas' }), existing.id, true);
  });

  it('the same name: "Išsaugoti kaip naują" makes a new one', async () => {
    const { onSave } = await form({ existing: [toOwnFood(row({ name: 'Jogurtas' }))] });
    await press(lt.own.save);
    await press(lt.own.sameNew);
    expect(onSave).toHaveBeenCalledWith(expect.anything(), null, true);
  });

  it('shows which numbers were converted and which are an upper limit', async () => {
    await form({ converted: ['kcal'], upper: ['fat'], notes: ['Paimtas stulpelis: „100 g“.'] });
    expect(screen.getByText('↻ ' + lt.own.converted)).toBeTruthy();
    expect(screen.getByText('≤ ' + lt.own.upperLimit)).toBeTruthy();
    expect(screen.getByText('Paimtas stulpelis: „100 g“.')).toBeTruthy();
  });
});

const LABEL: LabelResult = {
  name: 'Jogurtas', brand: 'Pienas',
  variants: [{
    form: 'as_sold', per_100g: { kj: 251, kcal: null, protein_g: 4, fat_g: 0.5, carbs_g: 5, sugar_g: 4, sat_fat_g: null, fiber_g: null, salt_g: null, sodium_mg: 40, less_than: ['fat_g'] },
    per_100ml: null, per_portion: null, portion_g: null, portion_ml: null,
  }],
};
const MLONLY: LabelResult = { name: 'Sultys', brand: null, variants: [{ form: 'as_sold', per_100g: null, per_100ml: { kj: null, kcal: 46, protein_g: 0.5, fat_g: 0, carbs_g: 10.5, sugar_g: 10.5, sat_fat_g: null, fiber_g: null, salt_g: null, sodium_mg: null, less_than: [] }, per_portion: null, portion_g: null, portion_ml: null }] };
const BOTH: LabelResult = {
  name: 'Ryžiai', brand: null,
  variants: [
    { form: 'dry', per_100g: { kj: null, kcal: 350, protein_g: 7, fat_g: 1, carbs_g: 77, sugar_g: null, sat_fat_g: null, fiber_g: null, salt_g: null, sodium_mg: null, less_than: [] }, per_100ml: null, per_portion: null, portion_g: null, portion_ml: null },
    { form: 'prepared', per_100g: { kj: null, kcal: 120, protein_g: 2.5, fat_g: 0.3, carbs_g: 26, sugar_g: null, sat_fat_g: null, fiber_g: null, salt_g: null, sodium_mg: null, less_than: [] }, per_100ml: null, per_portion: null, portion_g: null, portion_ml: null },
  ],
};

function fakeOwn(existing: OwnFood[] = []) {
  const created: { id: string; name: string; form: string | null }[] = [];
  const api: OwnFoodsApi = {
    list: jest.fn(async () => existing),
    search: jest.fn(async () => []),
    get: jest.fn(async (id: string) => existing.find((f) => f.id === id) ?? null),
    findByBarcode: jest.fn(async (_c: string) => null),
    setBarcode: jest.fn(),
    create: jest.fn(async (id, input) => { created.push({ id, name: input.name, form: input.form }); return toOwnFood(row({ id, name: input.name, form: input.form })); }),
    update: jest.fn(async (id, input) => toOwnFood(row({ id, name: input.name }))),
    setDeleted: jest.fn(),
    createWithMovedBarcode: jest.fn(),
  };
  return { api, created };
}
const fakePhoto = (label: LabelResult): PhotoApi => ({ recognize: jest.fn(), recognizeText: jest.fn(), readLabel: jest.fn(async () => ({ label, dropped: 0 })) });

async function openLabel(label: LabelResult) {
  setParams({ nuo: 'etikete' });
  const own = fakeOwn();
  const photo = fakePhoto(label);
  await render(<><OwnFoodScreen api={own.api} diary={fakeDiary().api} photo={photo} /><Confirmation /></>);
  await settle();
  await press(lt.own.labelTake);
  await press(lt.photo.send);
  return { own, photo };
}

describe('adding from a label photo', () => {
  it('shows every value in the form: kJ became kcal, "less than" is marked, and nothing is ticked', async () => {
    await openLabel(LABEL);
    expect(screen.getByText(lt.own.column100g)).toBeTruthy();
    expect((screen.getByLabelText(lt.own.fields.kcal).props as { value: string }).value).toBe('60'); // 251 kJ / 4.184
    expect(screen.getByText(/Energija perskaičiuota iš kJ/)).toBeTruthy();
    expect(screen.getByText(/Druska perskaičiuota iš natrio/)).toBeTruthy();
    expect((screen.getByLabelText(lt.own.fields.salt).props as { value: string }).value).toBe('0,1'); // 40 mg x 2.5
    expect((screen.getByLabelText(lt.own.fields.fat).props as { value: string }).value).toBe('0,5'); // "< 0,5 g" stays 0,5, not 0
    expect(screen.getByText('≤ ' + lt.own.upperLimit)).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: lt.own.tick }).props.accessibilityState.checked).toBe(false);
  });

  it('"Atgal" right after a label was read asks first, instead of dropping the paid reading', async () => {
    await openLabel(LABEL);
    await press(lt.common.back);
    expect(router.back).not.toHaveBeenCalled();
    expect(screen.getByText(lt.own.leaveTitle)).toBeTruthy();
  });

  it('a per 100 ml label is saved as 100 ml: no density question, the values stay as printed', async () => {
    const { own } = await openLabel(MLONLY);
    expect(screen.queryByText(/sveria 100 ml/)).toBeNull();
    expect((screen.getByLabelText(lt.own.fields.kcal).props as { value: string }).value).toBe('46');
    expect(screen.getByText(/Paimtas stulpelis: „100 ml“/)).toBeTruthy();
    expect(screen.getByText(lt.own.valuesTitleMl)).toBeTruthy();
    await press(lt.own.save);
    expect(own.api.create).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ basis: 'ml' }));
  });

  it('dry and prepared on one label: the person picks one', async () => {
    const { own } = await openLabel(BOTH);
    expect(screen.getByText(lt.own.variantTitle)).toBeTruthy();
    await press(lt.own.variantPrepared);
    expect((screen.getByLabelText(lt.own.fields.kcal).props as { value: string }).value).toBe('120');
    expect((screen.getByLabelText(lt.own.name).props as { value: string }).value).toBe('Ryžiai (paruoštas)');
    await press(lt.own.save);
    expect(own.created).toEqual([expect.objectContaining({ name: 'Ryžiai (paruoštas)', form: 'prepared' })]);
    expect(router.replace).toHaveBeenCalled();
  });

  it('dry and prepared: "abu kaip atskirus produktus" saves two products, one after the other', async () => {
    const { own } = await openLabel(BOTH);
    await press(lt.own.variantBoth);
    expect((screen.getByLabelText(lt.own.name).props as { value: string }).value).toBe('Ryžiai (sausas)');
    await press(lt.own.save);
    expect(router.replace).not.toHaveBeenCalled();
    expect((screen.getByLabelText(lt.own.name).props as { value: string }).value).toBe('Ryžiai (paruoštas)');
    await press(lt.own.save);
    expect(own.created.map((c) => c.form)).toEqual(['dry', 'prepared']);
    expect(new Set(own.created.map((c) => c.id)).size).toBe(2);
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it('a failed save keeps the same product id, so the retry cannot make a second product', async () => {
    const { own } = await openLabel(LABEL);
    (own.api.create as jest.Mock).mockRejectedValueOnce(new Error('x'));
    await press(lt.own.save);
    expect(screen.getByText(lt.own.failed)).toBeTruthy();
    await press(lt.own.save);
    const calls = (own.api.create as jest.Mock).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][0]).toBe(calls[1][0]);
  });
});

describe('choosing how to add', () => {
  it('has two clear ways: label photo and by hand', async () => {
    const own = fakeOwn();
    await render(<OwnFoodScreen api={own.api} diary={fakeDiary().api} photo={fakePhoto(LABEL)} />);
    await settle();
    expect(button(lt.own.pathLabel)).toBeTruthy();
    await press(lt.own.pathHand);
    expect(screen.getByLabelText(lt.own.name)).toBeTruthy();
    expect((screen.getByLabelText(lt.own.fields.kcal).props as { value: string }).value).toBe('');
  });

  it('by hand: values stay unknown (not 0) when left empty', async () => {
    const own = fakeOwn();
    setParams({ nuo: 'ranka' });
    await render(<OwnFoodScreen api={own.api} diary={fakeDiary().api} photo={null} />);
    await settle();
    await typeInto(lt.own.name, 'Mano sriuba');
    await typeInto(lt.own.fields.kcal, '45');
    await press(lt.own.save);
    const input = (own.api.create as jest.Mock).mock.calls[0][1];
    expect(input.values).toMatchObject({ kcal: 45, protein: null, fat: null, salt: null });
    expect(input.origin).toBe('manual');
    expect(input.tick).toBe(false);
  });
});

describe('a code from the scanner (kodas)', () => {
  const save = async (params: Record<string, string>) => {
    const own = fakeOwn();
    setParams(params);
    await render(<OwnFoodScreen api={own.api} diary={fakeDiary().api} photo={null} />);
    await settle();
    await typeInto(lt.own.name, 'Mano sriuba');
    await typeInto(lt.own.fields.kcal, '45');
    return own;
  };
  it('is shown on the form and saved with the new product', async () => {
    const own = await save({ nuo: 'ranka', kodas: '5901234123457' });
    expect(screen.getByText(lt.scan.willSaveCode('5 901234 123457'))).toBeTruthy();
    await press(lt.own.save);
    expect((own.api.create as jest.Mock).mock.calls[0][1]).toMatchObject({ barcode: '5901234123457' });
  });
  it('a code that is wrong or an in-store code is ignored, never saved', async () => {
    for (const kodas of ['5901234123458', '2112345678900', 'abc']) {
      const own = await save({ nuo: 'ranka', kodas });
      expect(screen.queryByText(/brūkšninis kodas/i)).toBeNull();
      await press(lt.own.save);
      expect((own.api.create as jest.Mock).mock.calls[0][1]).not.toHaveProperty('barcode');
      jest.clearAllMocks();
    }
  });
  it('a change of an existing product does not carry the code (it is changed from the product screen)', async () => {
    const own = fakeOwn([toOwnFood(row())]);
    setParams({ id: row().id, kodas: '5901234123457' });
    await render(<OwnFoodScreen api={own.api} diary={fakeDiary().api} photo={null} />);
    await settle();
    expect(screen.queryByText(lt.scan.willSaveCode('5 901234 123457'))).toBeNull();
  });
});

describe('a scanned code and a product with the same name', () => {
  const NEW = '5901234123457';
  const OLD = '4006381333931';
  const sameName = (barcode: string | null) => toOwnFood(row({ name: 'Jogurtas', barcode }));

  it('form: updating the existing product without a code of its own just goes on (the code is saved with it)', async () => {
    const existing = sameName(null);
    const { onSave } = await form({ existing: [existing], scannedCode: NEW });
    await press(lt.own.save);
    await press(lt.own.sameUpdate);
    expect(screen.queryByText(lt.scan.replaceConfirm)).toBeNull();
    expect(onSave).toHaveBeenCalledWith(expect.anything(), existing.id, true);
  });
  it('form: a product that has ANOTHER code shows the old and the new one and waits for the person', async () => {
    const existing = sameName(OLD);
    const { onSave } = await form({ existing: [existing], scannedCode: NEW });
    await press(lt.own.save);
    await press(lt.own.sameUpdate);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText(lt.scan.replaceTitle('Jogurtas'))).toBeTruthy();
    expect(screen.getByText(lt.scan.replaceOld('4 006381 333931'))).toBeTruthy();
    expect(screen.getByText(lt.scan.replaceNew('5 901234 123457'))).toBeTruthy();
    await press(lt.scan.replaceConfirm);
    expect(onSave).toHaveBeenCalledWith(expect.anything(), existing.id, true);
  });
  it('form: "Palikti seną kodą" saves the values but not the new code', async () => {
    const existing = sameName(OLD);
    const { onSave } = await form({ existing: [existing], scannedCode: NEW });
    await press(lt.own.save);
    await press(lt.own.sameUpdate);
    await press(lt.scan.replaceKeep);
    expect(onSave).toHaveBeenCalledWith(expect.anything(), existing.id, false);
  });
  it('form: the same code on the existing product is no question', async () => {
    const existing = sameName(NEW);
    const { onSave } = await form({ existing: [existing], scannedCode: NEW });
    await press(lt.own.save);
    await press(lt.own.sameUpdate);
    expect(onSave).toHaveBeenCalledWith(expect.anything(), existing.id, true);
  });
  it('form: a code that belongs to another product names that product and offers saving without the code', async () => {
    const holder = toOwnFood(row({ id: '33333333-3333-4333-8333-333333333333', name: 'Kitas produktas', barcode: NEW }));
    const onSave = jest.fn().mockRejectedValueOnce(new OwnFoodsError('barcode-taken', holder)).mockResolvedValueOnce(undefined);
    await render(<OwnFoodForm title="t" start={startOf()} existing={[]} editing={null} allowGuessOrigin={false} onSave={onSave} onBack={jest.fn()} scannedCode={NEW} />);
    await press(lt.own.save);
    expect(screen.getByText(lt.scan.taken('Kitas produktas'))).toBeTruthy();
    expect(screen.queryByText(lt.own.failed)).toBeNull();
    await press(lt.scan.saveWithoutCode);
    expect(onSave).toHaveBeenLastCalledWith(expect.anything(), null, false);
  });
  it('form: a code taken by a product that could not be found out still gets its own message', async () => {
    const onSave = jest.fn().mockRejectedValue(new OwnFoodsError('barcode-taken', null));
    await render(<OwnFoodForm title="t" start={startOf()} existing={[]} editing={null} allowGuessOrigin={false} onSave={onSave} onBack={jest.fn()} scannedCode={NEW} />);
    await press(lt.own.save);
    expect(screen.getByText(lt.scan.takenUnknown)).toBeTruthy();
  });

  const screenWith = async (existing: OwnFood[], params: Record<string, string> = {}) => {
    const own = fakeOwn(existing);
    setParams({ nuo: 'ranka', kodas: NEW, valgis: 'pietus', diena: '2026-12-15', ...params });
    await render(<><OwnFoodScreen api={own.api} diary={fakeDiary().api} photo={null} /><Confirmation /></>);
    await settle();
    await typeInto(lt.own.name, 'Jogurtas');
    await typeInto(lt.own.fields.kcal, '45');
    await press(lt.own.save);
    return own;
  };
  it('screen: "Atnaujinti esamą" keeps the scanned code on the existing product (it used to be lost)', async () => {
    const existing = sameName(null);
    const own = await screenWith([existing]);
    await press(lt.own.sameUpdate);
    expect(own.api.update).toHaveBeenCalledWith(existing.id, expect.objectContaining({ barcode: NEW }));
    expect(own.api.create).not.toHaveBeenCalled();
  });
  it('screen: another code on the existing product is asked about first; nothing is written before the answer', async () => {
    const existing = sameName(OLD);
    const own = await screenWith([existing]);
    await press(lt.own.sameUpdate);
    expect(own.api.update).not.toHaveBeenCalled();
    await press(lt.scan.replaceConfirm);
    expect(own.api.update).toHaveBeenCalledWith(existing.id, expect.objectContaining({ barcode: NEW }));
  });
  it('screen: "Palikti seną kodą" updates the values and leaves the stored code alone', async () => {
    const existing = sameName(OLD);
    const own = await screenWith([existing]);
    await press(lt.own.sameUpdate);
    await press(lt.scan.replaceKeep);
    expect((own.api.update as jest.Mock).mock.calls[0][1]).not.toHaveProperty('barcode');
  });
  it('screen: day and meal go on to the product with the way "kodas", for a new product and for an updated one', async () => {
    const created = await screenWith([]);
    expect(created.api.create).toHaveBeenCalled();
    const id = (created.api.create as jest.Mock).mock.calls[0][0];
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/produktas/[id]', params: { id, valgis: 'pietus', diena: '2026-12-15', budas: 'kodas' } });
    jest.clearAllMocks();
    const existing = sameName(null);
    await screenWith([existing]);
    await press(lt.own.sameUpdate);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/produktas/[id]', params: { id: existing.id, valgis: 'pietus', diena: '2026-12-15', budas: 'kodas' } });
  });
  it('screen: without a scanned code nothing about the way is added', async () => {
    const own = fakeOwn();
    setParams({ nuo: 'ranka' });
    await render(<><OwnFoodScreen api={own.api} diary={fakeDiary().api} photo={null} /><Confirmation /></>);
    await settle();
    await typeInto(lt.own.name, 'Sriuba');
    await typeInto(lt.own.fields.kcal, '45');
    await press(lt.own.save);
    const id = (own.api.create as jest.Mock).mock.calls[0][0];
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/produktas/[id]', params: { id } });
  });
});

describe('saving an unclear entry as an own product', () => {
  it('prefills the name and the per 100 g guess with origin "AI spėjimas", and the same name offers an update', async () => {
    const diary = fakeDiary();
    const existing = toOwnFood(row({ name: 'Domašnis padažas' }));
    const own = fakeOwn([existing]);
    const entry = { id: 'e9', clientId: 'c', batchId: null, localDate: '2026-12-16', meal: 'pietus' as const, name: 'Domašnis padažas', referenceFoodId: null, foodId: null, confidence: 'unclear' as const, note: null, basis: 'g' as const, grams: 40, ml: null, portionLabel: null, portionCount: null, kcal: 80, protein: 0.4, fat: 4, carbs: 8, fiber: null, sugar: null, satFat: null, salt: null, deleted: false };
    jest.spyOn(diary.api, 'entry').mockResolvedValue(entry);
    setParams({ irasas: 'e9' });
    await render(<OwnFoodScreen api={own.api} diary={diary.api} photo={null} />);
    await settle();
    expect((screen.getByLabelText(lt.own.name).props as { value: string }).value).toBe('Domašnis padažas');
    expect((screen.getByLabelText(lt.own.fields.kcal).props as { value: string }).value).toBe('200'); // 80 kcal in 40 g
    expect((screen.getByLabelText(lt.own.fields.fiber).props as { value: string }).value).toBe(''); // unknown stays unknown
    expect(screen.getByRole('checkbox', { name: lt.own.tick }).props.accessibilityState.disabled).toBe(true);
    await press(lt.own.save);
    expect(screen.getByText(lt.own.sameTitle)).toBeTruthy();
    await press(lt.own.sameUpdate);
    expect(own.api.update).toHaveBeenCalledWith(existing.id, expect.objectContaining({ origin: 'ai_guess', tick: false }));
    expect(own.api.create).not.toHaveBeenCalled();
  });
});

describe('changing an own product', () => {
  it('opens with its values, and saving updates that product', async () => {
    const food = toOwnFood(row({ verification: 'verified' }));
    const own = fakeOwn([food]);
    setParams({ id: food.id });
    await render(<OwnFoodScreen api={own.api} diary={fakeDiary().api} photo={null} />);
    await settle();
    expect((screen.getByLabelText(lt.own.fields.protein).props as { value: string }).value).toBe('4');
    expect(screen.getByRole('checkbox', { name: lt.own.tick }).props.accessibilityState.checked).toBe(true);
    await typeInto(lt.own.fields.protein, '4,5');
    expect(screen.getByRole('checkbox', { name: lt.own.tick }).props.accessibilityState.checked).toBe(false);
    await press(lt.own.save);
    expect(own.api.update).toHaveBeenCalledWith(food.id, expect.objectContaining({ tick: false }));
  });

  it('a deleted product is not found', async () => {
    const own = fakeOwn([toOwnFood(row({ deleted_at: '2026-12-01T00:00:00Z' }))]);
    setParams({ id: '22222222-2222-4222-8222-222222222222' });
    await render(<OwnFoodScreen api={own.api} diary={fakeDiary().api} photo={null} />);
    await settle();
    expect(screen.getByText(lt.own.notFoundTitle)).toBeTruthy();
  });
});
