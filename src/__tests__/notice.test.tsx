import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Notice } from '@/components/notice';
import { tokens } from '@/theme/tokens';

describe('Notice: one sign (the icon), then the words', () => {
  it('shows the words without any typed sign and with one icon; role alert is kept', async () => {
    await render(<Notice tone="error" role="alert">Nepavyko išsaugoti</Notice>);
    const text = screen.getByText('Nepavyko išsaugoti');
    expect(text.props.children).toBe('Nepavyko išsaugoti');
    expect(screen.getByRole('alert')).toBeTruthy();
    // the icon is decoration for screen readers: the alert is read as the words alone
    expect(screen.getByRole('alert')).toHaveTextContent('Nepavyko išsaugoti');
  });
  it('the text takes the colour of its tone from the tokens', async () => {
    await render(<Notice tone="unclear">Patikrinkite</Notice>);
    expect(StyleSheet.flatten(screen.getByText('Patikrinkite').props.style).color).toBe(tokens.light.state.unclear.text);
  });
  it('a long message wraps inside its box (flex 1, min width 0) instead of pushing the icon out', async () => {
    await render(<Notice>{'x'.repeat(200)}</Notice>);
    const style = StyleSheet.flatten(screen.getByText('x'.repeat(200)).props.style);
    expect(style.flex).toBe(1);
    expect(style.minWidth).toBe(0);
  });
});
