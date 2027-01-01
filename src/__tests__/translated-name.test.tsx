import { render, screen } from '@testing-library/react-native';

import { parseLookup, toOffFood, type OffFoodRow } from '@/domain/off-food';
import { cleanTranslation, displayName } from '@/domain/translated-name';
import { ReferenceFoodRow } from '@/features/foods/reference-food-row';
import { TranslatedMark } from '@/features/foods/translated-mark';
import { lt } from '@/i18n/lt';
import { resetTestWorld } from '@/test-utils/helpers';

const CODE = '5901234123457';
const row = (over: Partial<OffFoodRow> = {}): OffFoodRow => ({
  id: '33333333-3333-4333-8333-333333333333', barcode: CODE, name: 'Whole milk 3.5% fat UHT', brand: 'Brand', serving_g: null, kcal_per100: 64, protein_g_per100: 3.3, fat_g_per100: 3.5, carbs_g_per100: 4.8,
  fiber_g_per100: 0, sugar_g_per100: 4.8, sat_fat_g_per100: 2.3, salt_g_per100: 0.1, value_marks: {}, license: 'ODbL 1.0', source_url: `https://world.openfoodfacts.org/product/${CODE}`,
  source_version: 'api 3.6', imported_at: '2026-12-10T08:00:00Z', ...over,
});

describe('displayName', () => {
  it.each([
    ['null', null], ['undefined', undefined], ['blank', '   '], ['empty', ''], ['a number', 5], ['an object', {}],
  ])('no translation (%s): the name as it is, no original', (_n, v) => {
    expect(displayName('Milk', v)).toEqual({ title: 'Milk', original: null });
  });
  it('equal to the name is not translated, also with other case and spaces around', () => {
    expect(displayName('Kefyras', 'Kefyras')).toEqual({ title: 'Kefyras', original: null });
    expect(displayName('Kefyras', '  KEFYRAS ')).toEqual({ title: 'Kefyras', original: null });
    expect(displayName(' Žuvis ', 'žuvis')).toEqual({ title: ' Žuvis ', original: null });
  });
  it('a real translation: the translation is the title, the name is the original; spaces trimmed', () => {
    expect(displayName('Whole milk', '  Nenugriebtas UHT pienas, 3,5 % riebumo ')).toEqual({ title: 'Nenugriebtas UHT pienas, 3,5 % riebumo', original: 'Whole milk' });
  });
  it('cleanTranslation keeps only a non-blank string', () => {
    expect(cleanTranslation(' a ')).toBe('a');
    expect(cleanTranslation('')).toBeNull();
    expect(cleanTranslation(3)).toBeNull();
  });
});

describe('the field is read tolerantly', () => {
  it('a stored row: missing, null, blank, wrong type or real', () => {
    expect(toOffFood(row()).nameLtAuto).toBeNull();
    expect(toOffFood(row({ name_lt_auto: null })).nameLtAuto).toBeNull();
    expect(toOffFood(row({ name_lt_auto: '  ' })).nameLtAuto).toBeNull();
    expect(toOffFood(row({ name_lt_auto: 7 as never })).nameLtAuto).toBeNull();
    expect(toOffFood(row({ name_lt_auto: 'Pienas' })).nameLtAuto).toBe('Pienas');
  });
  const answer = (food: Record<string, unknown>) =>
    parseLookup(200, { status: 'found', from: 'cache', stale: false, food: { id: 'x1', barcode: CODE, name: 'Milk', brand: null, serving_g: null, per100: { kcal: 64, protein: 3, fat: 3, carbs: 5, fiber: null, sugar: 5, satFat: 2, salt: 0.1 }, marks: {}, license: 'ODbL 1.0', source_url: '', source_version: 'v', imported_at: '2026-12-10T08:00:00Z', ...food } });
  it('the function answer: never throws, whatever the field is', () => {
    for (const v of [undefined, null, '', '   ', 5, ['a'], { a: 1 }]) {
      const a = answer({ name_lt_auto: v });
      expect(a?.status === 'found' && a.food.nameLtAuto).toBeNull();
    }
    const ok = answer({ name_lt_auto: ' Pienas ' });
    expect(ok?.status === 'found' && ok.food.nameLtAuto).toBe('Pienas');
    const none = answer({});
    expect(none?.status === 'found' && none.food.nameLtAuto).toBeNull();
  });
});

describe('list row', () => {
  beforeEach(() => resetTestWorld());
  it('translated: the translation, the tag (icon + words), the original, and one label with both', async () => {
    await render(<ReferenceFoodRow food={toOffFood(row({ name_lt_auto: 'Nenugriebtas UHT pienas, 3,5 % riebumo' }))} onOpen={() => undefined} />);
    expect(screen.getByText('Nenugriebtas UHT pienas, 3,5 % riebumo')).toBeTruthy();
    expect(screen.getByText(lt.off.translatedTag)).toBeTruthy();
    expect(screen.getByText(lt.off.originalLine('Whole milk 3.5% fat UHT'))).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Nenugriebtas UHT pienas, 3,5 % riebumo, išversta automatiškai, originalas Whole milk 3.5% fat UHT' })).toBeTruthy();
  });
  it.each([['equal', 'whole milk 3.5% fat uht'], ['null', null], ['missing', undefined]])('not translated (%s): no tag, no original line', async (_n, v) => {
    await render(<ReferenceFoodRow food={toOffFood(row({ name_lt_auto: v as string | null }))} onOpen={() => undefined} />);
    expect(screen.getByText('Whole milk 3.5% fat UHT')).toBeTruthy();
    expect(screen.queryByText(lt.off.translatedTag)).toBeNull();
    expect(screen.queryByText(/Originalas/)).toBeNull();
  });
  it('a product that is not from Open Food Facts never shows the mark', async () => {
    const f = { ...toOffFood(row({ name_lt_auto: 'Pienas' })), source: 'own' as const };
    await render(<ReferenceFoodRow food={f} onOpen={() => undefined} />);
    expect(screen.queryByText(lt.off.translatedTag)).toBeNull();
  });
  it('the mark alone', async () => {
    await render(<TranslatedMark original="Milk" />);
    expect(screen.getByText('Originalas: „Milk“')).toBeTruthy();
  });
});
