import { render, screen } from '@testing-library/react-native';

import { MacroLine } from '@/components/macro-line';
import { toReferenceFood } from '@/domain/reference-food';
import { AmountMacroLine } from '@/features/diary/amount-macro-line';

const text = (id = 'line') => screen.getByTestId(id).props.children.join('').replace(/\s/g, ' ');
const label = (id = 'line') => screen.getByTestId(id).props.accessibilityLabel as string;

describe('MacroLine', () => {
  it('writes kcal, B, R, A in that order with a label', async () => {
    await render(<MacroLine testID="line" prefix="100 g" kcal={150} protein={12.5} fat={3} carbs={0.4} />);
    expect(text()).toBe('100 g: 150 kcal · B 12,5 · R 3 · A 0,4');
    expect(label()).toBe('100 g: 150 kcal, baltymai 12,5 g, riebalai 3 g, angliavandeniai 0,4 g');
  });

  it('unknown is "–" (said as nežinoma), never 0; a real 0 stays 0', async () => {
    await render(<MacroLine testID="line" prefix="100 g" kcal={150} protein={12.5} fat={null} carbs={0} />);
    expect(text()).toBe('100 g: 150 kcal · B 12,5 · R – · A 0');
    expect(label()).toBe('100 g: 150 kcal, baltymai 12,5 g, riebalai nežinoma, angliavandeniai 0 g');
  });

  it('everything unknown: no 0 anywhere', async () => {
    await render(<MacroLine testID="line" prefix="100 ml" kcal={null} protein={null} fat={null} carbs={null} />);
    expect(text()).toBe('100 ml: kcal – · B – · R – · A –');
    expect(text().replace('100 ml', '')).not.toMatch(/0/);
    expect(label()).toBe('100 ml: kcal nežinoma, baltymai nežinoma, riebalai nežinoma, angliavandeniai nežinoma');
  });

  it('4-digit kcal uses the thousands space and stays one piece', async () => {
    await render(<MacroLine testID="line" kcal={1234} protein={100.5} fat={88} carbs={250} />);
    expect(text()).toBe('1 234 kcal · B 100,5 · R 88 · A 250');
    expect(screen.getByTestId('line').props.children.join('')).toContain('1\u202f234\u00A0kcal');
  });

  it('marks of Open Food Facts stay before the number', async () => {
    await render(<MacroLine testID="line" kcal={150} protein={0.5} fat={null} carbs={3} marks={{ protein: '<', carbs: '~' }} />);
    expect(text()).toBe('150 kcal · B <0,5 · R – · A ~3');
  });
});

const drink = toReferenceFood({
  id: 'd', source: 'usda', name: 'Sultys', kcal_per100: 42, protein_g_per100: 0, fat_g_per100: null, carbs_g_per100: 10.6,
  fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, note: null, doubtful: false, source_version: 'x',
});
const ml = { ...drink, basis: 'ml' as const };

describe('AmountMacroLine', () => {
  it('scales per-100 values to the grams; unknown stays unknown', async () => {
    await render(<AmountMacroLine food={drink} amount={{ kind: 'grams', grams: 250 }} />);
    expect(text('amount-macro-line')).toBe('250 g: 105 kcal · B 0 · R – · A 26,5');
  });

  it('a drink uses ml', async () => {
    await render(<AmountMacroLine food={ml} amount={{ kind: 'ml', ml: 330 }} />);
    expect(text('amount-macro-line')).toBe('330 ml: 139 kcal · B 0 · R – · A 35');
  });

  it('no or zero amount: the 100 g / 100 ml line of the product', async () => {
    const { rerender } = await render(<AmountMacroLine food={ml} amount={null} />);
    expect(text('amount-macro-line')).toBe('100 ml: 42 kcal · B 0 · R – · A 10,6');
    await rerender(<AmountMacroLine food={drink} amount={{ kind: 'grams', grams: 0 }} />);
    expect(text('amount-macro-line')).toBe('100 g: 42 kcal · B 0 · R – · A 10,6');
  });

  it('unknown kcal stays "–"', async () => {
    await render(<AmountMacroLine food={{ ...drink, per100: { ...drink.per100, kcal: null } }} amount={{ kind: 'grams', grams: 100 }} />);
    expect(text('amount-macro-line')).toContain('kcal – · B 0');
  });
});
