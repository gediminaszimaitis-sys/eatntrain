// Fonts and the type scale of style B.
//   Space Grotesk 700: headings.   Inter 400/500/600/700: text and small numbers (with tabular-nums).
//   JetBrains Mono 700: BIG numbers only (15 px and more: kcal, grams in the calculator, totals); at small sizes it is too wide.
// React Native does not pick a weight of a custom font from `fontWeight`, so every variant names its font family.
import type { TextStyle } from 'react-native';

export const FONT = {
  heading: 'SpaceGrotesk_700Bold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
  bodyBold: 'Inter_700Bold',
  mono: 'JetBrainsMono_700Bold',
} as const;
export type FontKey = keyof typeof FONT;

/** The weight the system font gets when the custom fonts could not be loaded (the fallback). */
const FALLBACK_WEIGHT: Record<FontKey, TextStyle['fontWeight']> = {
  heading: '700',
  body: '400',
  bodyMedium: '500',
  bodySemi: '600',
  bodyBold: '700',
  mono: '700',
};

/** The smallest text anywhere in the app. */
export const MIN_TEXT = 12;
/** JetBrains Mono is used only from this size up. */
export const MONO_MIN_SIZE = 15;

export type TypeSpec = { font: FontKey; size: number; lineHeight: number; tabular?: boolean; letterSpacing?: number };

export const TYPE = {
  h1: { font: 'heading', size: 30, lineHeight: 36 },
  h2: { font: 'heading', size: 21, lineHeight: 26 },
  body: { font: 'body', size: 16, lineHeight: 24 },
  bodyStrong: { font: 'bodySemi', size: 16, lineHeight: 24 },
  small: { font: 'body', size: 13, lineHeight: 18 },
  smallStrong: { font: 'bodySemi', size: 13, lineHeight: 18 },
  micro: { font: 'bodyMedium', size: MIN_TEXT, lineHeight: 16 },
  /** Labels of the bottom tab bar: the smallest size, with room for descenders (ę, į, y, ų). */
  tab: { font: 'bodyMedium', size: MIN_TEXT, lineHeight: 18 },
  tabStrong: { font: 'bodySemi', size: MIN_TEXT, lineHeight: 18 },
  label: { font: 'bodyBold', size: 15, lineHeight: 20, letterSpacing: 0.6 },
  /** Small numbers in tables and chips: Inter with equal-width digits. */
  number: { font: 'bodyMedium', size: 14, lineHeight: 20, tabular: true },
  numberStrong: { font: 'bodyBold', size: 14, lineHeight: 20, tabular: true },
  /** Big numbers (15 px and more): Mono. */
  numberLarge: { font: 'mono', size: 20, lineHeight: 26 },
  big: { font: 'mono', size: 42, lineHeight: 48 },
} as const satisfies Record<string, TypeSpec>;
export type TypeVariant = keyof typeof TYPE;

/** The React Native style of a variant, with the system-font fallback when the custom fonts are not available. */
export function typeStyle(variant: TypeVariant, customFonts: boolean): TextStyle {
  const spec: TypeSpec = TYPE[variant];
  return {
    fontSize: spec.size,
    lineHeight: spec.lineHeight,
    ...(spec.letterSpacing ? { letterSpacing: spec.letterSpacing } : null),
    ...(spec.tabular ? { fontVariant: ['tabular-nums' as const] } : null),
    ...(customFonts ? { fontFamily: FONT[spec.font] } : { fontWeight: FALLBACK_WEIGHT[spec.font] }),
  };
}
