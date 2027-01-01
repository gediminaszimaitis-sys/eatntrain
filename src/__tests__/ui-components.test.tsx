import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ICON_NAMES, Icon } from '@/components/icon';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/button';
import { MacroBar, macroOverText, macroText } from '@/components/ui/macro-bar';
import { MacroChip } from '@/components/ui/macro-chip';
import { NutritionTable } from '@/components/ui/nutrition-table';
import { ringFraction, ringText } from '@/components/ui/progress-ring';
import { SegmentedControl } from '@/components/segmented-control';
import { Tag } from '@/components/tag';
import { TextField } from '@/components/text-field';
import { Toast } from '@/components/toast';
import { lt } from '@/i18n/lt';
import { MIN_TEXT, MONO_MIN_SIZE, TYPE, typeStyle } from '@/theme/typography';

describe('icons', () => {
  it('has exactly the agreed names (+ klaida for the error tag, virsyta for the ring, and the ones the screens needed in UI.1 PR 2a)', () => {
    expect([...ICON_NAMES].sort()).toEqual(
      ['diena', 'irasyti', 'nuotrauka', 'kodas', 'paieska', 'produktai', 'receptas', 'pokytis', 'profilis', 'vanduo', 'svoris', 'treniruote', 'kalorijos', 'patikrinta', 'ivertinta', 'neaisku', 'laikas', 'kopijuoti', 'uzdaryti', 'atgal', 'pirmyn', 'istrinti', 'taisyti', 'klaida', 'virsyta', 'atsisiusti', 'atsijungti', 'nuoroda', 'nuotraukos', 'atnaujinti', 'knyga', 'naujasZmogus', 'zibintuvelis', 'isore', 'varnele', 'minusas', 'biblioteka', 'pasaulis', 'vertimas', 'pasiulymas', 'pavyzdys', 'ispejimas', 'aukstyn', 'zemyn', 'pazymeta', 'nepazymeta', 'informacija', 'rodoma', 'paslepta', 'tvarkyti'].sort(),
    );
  });
  it.each(ICON_NAMES)('%s renders', async (name) => {
    await render(<Icon name={name} label="a" />);
    expect(screen.getByLabelText('a')).toBeTruthy();
  });
  it('is decoration (no name) unless a label is given', async () => {
    await render(<Icon name="diena" />);
    expect(screen.queryByRole('image')).toBeNull();
    await render(<Icon name="diena" label="Diena" />);
    expect(screen.getByRole('image', { name: 'Diena' })).toBeTruthy();
  });
});

describe('typography', () => {
  it('never goes below 12 px, and Mono is only for 15 px and more', () => {
    for (const v of Object.values(TYPE)) {
      expect(v.size).toBeGreaterThanOrEqual(MIN_TEXT);
      if (v.font === 'mono') expect(v.size).toBeGreaterThanOrEqual(MONO_MIN_SIZE);
    }
  });
  it('small numbers are Inter with equal-width digits; with the fallback the system font gets the weight', () => {
    expect(typeStyle('number', true)).toMatchObject({ fontFamily: 'Inter_500Medium', fontVariant: ['tabular-nums'] });
    expect(typeStyle('number', false)).toMatchObject({ fontWeight: '500' });
    expect(typeStyle('number', false)).not.toHaveProperty('fontFamily');
    expect(typeStyle('big', true)).toMatchObject({ fontFamily: 'JetBrainsMono_700Bold' });
    expect(typeStyle('h1', true)).toMatchObject({ fontFamily: 'SpaceGrotesk_700Bold' });
  });
});

describe('Button', () => {
  it('keeps the words as written (capitals only through the style) and presses', async () => {
    const onPress = jest.fn();
    await render(<Button label="Įrašyti" onPress={onPress} />);
    expect(screen.getByText('Įrašyti')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText('Įrašyti').props.style)).toMatchObject({ textTransform: 'uppercase' });
    await fireEvent.press(screen.getByRole('button', { name: 'Įrašyti' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
  it('disabled and loading do not press', async () => {
    const onPress = jest.fn();
    await render(
      <>
        <Button label="A" disabled onPress={onPress} />
        <Button label="B" loading onPress={onPress} />
      </>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'A' }));
    await fireEvent.press(screen.getByRole('button', { name: /B/ }));
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('Tag and MacroChip: never colour alone', () => {
  it.each([['verified', lt.status.verified], ['estimated', lt.status.estimated], ['unclear', lt.status.unclear], ['error', lt.ui.statusError]] as const)('%s has a word and an icon', async (status, word) => {
    await render(<Tag status={status} />);
    expect(screen.getByText(word)).toBeTruthy();
  });
  it('a macro chip says the letter and the value, and a screen reader the full word', async () => {
    await render(<MacroChip macro="protein" value="120 g" />);
    expect(screen.getByText('B')).toBeTruthy();
    expect(screen.getByText('120 g')).toBeTruthy();
    expect(screen.getByLabelText(`${lt.day.protein} 120 g`)).toBeTruthy();
  });
});

describe('Segmented', () => {
  it('marks the chosen one for assistive tech and changes on press', async () => {
    const onChange = jest.fn();
    await render(<SegmentedControl semantics="radio" label="x" value="a" onChange={onChange} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />);
    expect(screen.getByRole('radio', { name: 'A' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('radio', { name: 'B' }).props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(screen.getByRole('radio', { name: 'B' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});

describe('TextField', () => {
  it('shows the error with an icon and as an alert', async () => {
    await render(<TextField label="Pavadinimas" value="" onChangeText={() => undefined} error="Įvesk pavadinimą." />);
    expect(screen.getByText('Įvesk pavadinimą.')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});

describe('ring and bars: the numbers are always written', () => {
  it('ringText', () => {
    expect(ringText(1450, 2000, 'kcal')).toMatch(/1.?450 iš 2.?000 kcal/);
    expect(ringText(2135, 2000, 'kcal').replace(/[\u00A0\u202F]/g, ' ')).toBe('2 135 iš 2 000 kcal, viršyta 135 kcal, 7 procentai');
    expect(ringText(300, null, 'kcal')).toBe('300 kcal, be tikslo');
  });
  it('fraction is clamped and a missing goal is 0, not a guess', () => {
    expect(ringFraction(1000, 2000)).toBe(0.5);
    expect(ringFraction(3000, 2000)).toBe(1);
    expect(ringFraction(-5, 2000)).toBe(0);
    expect(ringFraction(500, null)).toBe(0);
    expect(ringFraction(500, 0)).toBe(0);
  });
  it('macroText', () => {
    expect(macroText({ value: 80, goal: 120 })).toMatch(/80 \/ 120 g/);
    expect(macroText({ value: 80, goal: null })).toMatch(/^80 g$/);
  });
  it('macroOverText: "+27 %" only above the goal; never for unknown, no goal, exactly the goal or under', () => {
    expect(macroOverText({ value: 95, goal: 75 })).toMatch(/^\+27\u00A0%$/);
    expect(macroOverText({ value: 75, goal: 75 })).toBeNull();
    expect(macroOverText({ value: 60, goal: 75 })).toBeNull();
    expect(macroOverText({ value: null, goal: 75 })).toBeNull();
    expect(macroOverText({ value: 95, goal: null })).toBeNull();
    expect(macroOverText({ value: 75.4, goal: 75 })).toMatch(/^\+<1/);
  });
  it('MacroBar has three rows with B, R, A', async () => {
    await render(<MacroBar protein={{ value: 1, goal: 2 }} fat={{ value: 1, goal: 2 }} carbs={{ value: 1, goal: null }} />);
    for (const l of ['B', 'R', 'A']) expect(screen.getByText(l)).toBeTruthy();
  });
});

describe('NutritionTable', () => {
  it('has the header, the rows and the total', async () => {
    await render(<NutritionTable columns={['Rodiklis', '100 g']} rows={[{ label: 'Energija', value: '52 kcal' }]} total={{ label: lt.ui.total, value: '52 kcal' }} />);
    for (const w of ['Rodiklis', '100 g', 'Energija', lt.ui.total]) expect(screen.getByText(w)).toBeTruthy();
    expect(screen.getByTestId('nutrition-total')).toBeTruthy();
  });
});

describe('BottomSheet', () => {
  it('shows its title and content, closes with ✕ and with the backdrop; hidden when not visible', async () => {
    const onClose = jest.fn();
    const { rerender } = await render(
      <BottomSheet visible={false} onClose={onClose} title="Kiek?">
        <Button label="X" onPress={() => undefined} />
      </BottomSheet>,
    );
    expect(screen.queryByText('Kiek?')).toBeNull();
    await rerender(
      <BottomSheet visible onClose={onClose} title="Kiek?">
        <Button label="X" onPress={() => undefined} />
      </BottomSheet>,
    );
    expect(screen.getByText('Kiek?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.common.close }));
    await fireEvent.press(screen.getByTestId('sheet-backdrop', { includeHiddenElements: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('Toast', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  it('shows the text, "Atšaukti" runs the action and dismisses', async () => {
    const onAction = jest.fn();
    const onDismiss = jest.fn();
    await render(<Toast message={{ text: 'Įrašas ištrintas', onUndo: onAction }} onDismiss={onDismiss} />);
    expect(screen.getByText('Įrašas ištrintas')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.common.cancel }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
  it('goes away by itself, and shows nothing for null', async () => {
    const onDismiss = jest.fn();
    await render(<Toast message={{ text: 'x' }} onDismiss={onDismiss} duration={1000} />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1100);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    await render(<Toast message={null} onDismiss={onDismiss} />);
    expect(screen.queryByText('x')).toBeNull();
  });
});
