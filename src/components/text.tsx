import { Text as RNText, type TextProps } from 'react-native';

import { useTokens } from '@/theme/theme-override';
import type { Tokens } from '@/theme/tokens';
import { typeStyle, type TypeVariant } from '@/theme/typography';
import { useCustomFonts } from '@/theme/use-font-gate';

export type TextVariant = TypeVariant;

/** `error`: error text; `unclear`: the amber of the "Neaišku" state, also used for cautions; `over`: only for "more than the goal". */
export type TextTone = 'text' | 'textMuted' | 'primary' | 'onPrimary' | 'onAccent' | 'onInk' | 'error' | 'unclear' | 'over';

export function toneColor(t: Tokens, tone: TextTone): string {
  if (tone === 'error') return t.state.error.text;
  if (tone === 'unclear') return t.state.unclear.text;
  return t.color[tone];
}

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
  return <RNText {...(lines ? { numberOfLines: lines, ellipsizeMode: 'tail' as const } : null)} {...rest} style={[typeStyle(variant, custom), { color: toneColor(t, tone) }, style]} />;
}
