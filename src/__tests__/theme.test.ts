import { palettes } from '@/theme/colors';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe.each(['light', 'dark'] as const)('%s palette', (name) => {
  const p = palettes[name];
  it.each([
    ['text on background', p.text, p.background],
    ['text on surface', p.text, p.surface],
    ['muted text on background', p.textMuted, p.background],
    ['muted text on surface', p.textMuted, p.surface],
    ['danger on background', p.danger, p.background],
    ['button text on primary', p.onPrimary, p.primary],
    ['primary on surface', p.primary, p.surface],
    ['warning on surface', p.warning, p.surface],
    ['warning on background', p.warning, p.background],
    ['primary on soft tint', p.primary, p.primarySoft],
    ['text on soft tint', p.text, p.primarySoft],
  ])('%s has contrast of at least 4.5', (_label, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
});
