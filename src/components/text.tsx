import { Text as RNText, type TextProps } from 'react-native';

import { useTokens } from '@/theme/theme-override';
import type { Tokens } from '@/theme/tokens';
import { typeStyle, type TypeVariant } from '@/theme/typography';
import { useCustomFonts } from '@/theme/use-font-gate';

/** The old variant names still work; each is one step of the new type scale (src/theme/typography.ts). */
export const LEGACY_VARIANTS = {
  title: 'h1',
  strong: 'bodyStrong',
  caption: 'small',
  captionStrong: 'smallStrong',
} as const satisfies Record<string, TypeVariant>;
export type TextVariant = TypeVariant | keyof typeof LEGACY_VARIANTS;

/** `danger` and `warning` are the old names of the error text and the "unclear" text colours. */
export type TextTone = 'text' | 'textMuted' | 'primary' | 'onPrimary' | 'onAccent' | 'onInk' | 'error' | 'over' | 'danger' | 'warning';

export function toneColor(t: Tokens, tone: TextTone): string {
  if (tone === 'error' || tone === 'danger') return t.state.error.text;
  if (tone === 'warning') return t.state.unclear.text;
  if (tone === 'over') return t.color.over;
  return t.color[tone];
}

export const variantOf = (v: TextVariant): TypeVariant => (v in LEGACY_VARIANTS ? LEGACY_VARIANTS[v as keyof typeof LEGACY_VARIANTS] : (v as TypeVariant));

type Props = TextProps & {
  variant?: TextVariant;
  tone?: TextTone;
  /** A name in a list or on a card: at most this many lines, then "…" (the full text stays in the accessibility label of the row). */
  lines?: number;
};

/** Text of style B: the variant fixes font, size and line height (never below 12 px); every text has a colour from the tokens. */
export function Text({ variant = 'body', tone = 'text', lines, style, ...rest }: Props) {
  const t = useTokens();
  const custom = useCustomFonts();
  return <RNText {...(lines ? { numberOfLines: lines, ellipsizeMode: 'tail' as const } : null)} {...rest} style={[typeStyle(variantOf(variant), custom), { color: toneColor(t, tone) }, style]} />;
}
