import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { Tag, STATUS_KEYS } from '@/components/tag';
import { Text } from '@/components/text';
import { Toast } from '@/components/toast';
import { lt } from '@/i18n/lt';
import { DaySummary } from '@/features/eat/day-summary';
import { FoodRow } from '@/features/eat/food-row';

// ~60 characters: the longest name a list has to hold
const LONG = 'Itin ilgas ekologiškas pilno grūdo avižinių dribsnių batonėlis su riešutais';

describe('Tag: exactly four statuses and a neutral kind', () => {
  it('has only the four statuses', () => {
    expect([...STATUS_KEYS].sort()).toEqual(['error', 'estimated', 'unclear', 'verified']);
  });
  it('a neutral tag is an icon and a word, and is not one of the statuses', async () => {
    await render(<Tag label="Receptas" icon="receptas" />);
    expect(screen.getByText('Receptas')).toBeTruthy();
    for (const w of [lt.status.verified, lt.status.estimated, lt.status.unclear, lt.ui.statusError]) expect(screen.queryByText(w)).toBeNull();
  });
});

describe('Text: a long name stays inside two lines', () => {
  it('lines limits the lines and cuts with an ellipsis', async () => {
    await render(<Text lines={2}>{LONG}</Text>);
    const node = screen.getByText(LONG);
    expect(node.props.numberOfLines).toBe(2);
    expect(node.props.ellipsizeMode).toBe('tail');
  });
  it('every Text has a colour from the tokens (never the default black)', async () => {
    await render(<Text>x</Text>);
    expect(screen.getByText('x').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ color: expect.any(String) })]));
  });
});

describe('a list row with a ~60 character name', () => {
  it('the name has 2 lines at most and the accessibility name is the full text', async () => {
    await render(
      <FoodRow
        food={{ id: 'a', name: LONG, source: 'reference', kind: 'food' } as never}
        subtitle="100 g: 400 kcal"
        onOpen={() => undefined}
      />,
    );
    expect(screen.getByText(LONG).props.numberOfLines).toBe(2);
    expect(screen.getByRole('link', { name: new RegExp(LONG) })).toBeTruthy();
  });
});

describe('Button and IconButton', () => {
  it('a long label wraps inside the button (it can shrink)', async () => {
    await render(<Button label={LONG} onPress={() => undefined} variant="secondary" />);
    expect(StyleSheet.flatten(screen.getByText(LONG).props.style)).toMatchObject({ flexShrink: 1 });
  });
  it('the filled icon button presses and keeps its name', async () => {
    const onPress = jest.fn();
    await render(<IconButton icon="irasyti" label="Pridėti" onPress={onPress} variant="filled" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Pridėti' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('Toast: same behaviour as the old Snackbar', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  it('says it with an icon and the words, is a live alert, and goes after 8 seconds', async () => {
    const onDismiss = jest.fn();
    await render(<Toast message={{ text: 'Įrašyta' }} onDismiss={onDismiss} />);
    expect(screen.getByText('Įrašyta')).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).toContain('"accessibilityLiveRegion":"polite"');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(7900);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(200);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
  it('"Atšaukti" runs the undo and dismisses; another word can be given', async () => {
    const onUndo = jest.fn();
    const onDismiss = jest.fn();
    await render(<Toast message={{ text: 'Ištrinta', onUndo, actionLabel: 'Grąžinti' }} onDismiss={onDismiss} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Grąžinti' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
  it('a warning has no undo button unless there is an undo', async () => {
    await render(<Toast message={{ text: 'Nepavyko', warning: true }} onDismiss={() => undefined} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Diena: the kcal ring and the macro bars replace the old bars', () => {
  const goal = (over = false) => ({ title: lt.day.calories, statement: 'Liko 100 kcal', detail: 'x', value: over ? 2135 : 1900, max: 2000, over });
  const protein = { title: lt.day.protein, statement: 'Liko 40 g', detail: 'x', value: 80, max: 120 };
  const minis = [
    { key: 'fat' as const, title: lt.day.fat, amount: { value: 45, goal: 60 } },
    { key: 'carbs' as const, title: lt.day.carbs, amount: { value: 190, goal: 210 } },
  ];
  it('shows one ring (a progress bar with the numbers in words) and a B, R, A bar for each macro', async () => {
    await render(
      <Card>
        <DaySummary kcal={goal()} protein={protein} minis={minis} />
      </Card>,
    );
    expect(screen.getByLabelText(/1.?900 iš 2.?000 kcal/)).toBeTruthy();
    for (const l of ['B', 'R', 'A']) expect(screen.getByText(l)).toBeTruthy();
    expect(screen.getByLabelText(`${lt.day.protein} 80 / 120 g`)).toBeTruthy();
  });
  it('an exceeded goal: the ring says it in words, and the line under the number always has the over icon (at 140 px it is the short "+7 %")', async () => {
    await render(<DaySummary kcal={goal(true)} protein={protein} minis={minis} />);
    expect(screen.getByLabelText(/viršyta 135 kcal, 7 procentai/)).toBeTruthy();
    expect(screen.getByTestId('ring-line-text').props.children).toMatch(/^\+7/);
  });
});

describe('ProgressBar-less checks of the migrated components', () => {
  it('Card renders its children', async () => {
    await render(
      <Card>
        <Text>Vidus</Text>
      </Card>,
    );
    expect(screen.getByText('Vidus')).toBeTruthy();
  });
});
