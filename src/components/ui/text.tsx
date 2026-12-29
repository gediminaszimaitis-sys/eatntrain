import { Text as RNText, type TextProps } from 'react-native';

import { useTokens } from '@/theme/theme-override';
import type { Tokens } from '@/theme/tokens';
import { typeStyle, type TypeVariant } from '@/theme/typography';
import { useCustomFonts } from '@/theme/use-font-gate';

export type UiTone = 'text' | 'textMuted' | 'primary' | 'onPrimary' | 'onAccent' | 'onInk' | 'error' | 'over';

export function toneColor(t: Tokens, tone: UiTone): string {
  if (tone === 'error') return t.state.error.text;
  if (tone === 'over') return t.color.over;
  return t.color[tone];
}

type Props = TextProps & { variant?: TypeVariant; tone?: UiTone };

/** Text of style B: the variant fixes font, size and line height (never below 12 px). */
export function Text({ variant = 'body', tone = 'text', style, ...rest }: Props) {
  const t = useTokens();
  const custom = useCustomFonts();
  return <RNText {...rest} style={[typeStyle(variant, custom), { color: toneColor(t, tone) }, style]} />;
}
