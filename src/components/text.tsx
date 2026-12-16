import { Text as RNText, type TextProps } from 'react-native';

import { MIN_FONT } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import type { Palette } from '@/theme/colors';

export const TEXT_VARIANTS = {
  title: { fontSize: 24, fontWeight: '700' },
  h2: { fontSize: 18, fontWeight: '700' },
  big: { fontSize: 28, fontWeight: '700' },
  body: { fontSize: 16, fontWeight: '400' },
  strong: { fontSize: 16, fontWeight: '600' },
  caption: { fontSize: MIN_FONT, fontWeight: '400' },
  captionStrong: { fontSize: MIN_FONT, fontWeight: '700' },
} as const;

export type TextVariant = keyof typeof TEXT_VARIANTS;
export type TextTone = keyof Pick<Palette, 'text' | 'textMuted' | 'primary' | 'danger' | 'warning' | 'onPrimary'>;

type Props = TextProps & { variant?: TextVariant; tone?: TextTone };

/** App text. Every size is at least MIN_FONT (12 px). */
export function Text({ variant = 'body', tone = 'text', style, ...rest }: Props) {
  const { colors } = useTheme();
  return <RNText {...rest} style={[TEXT_VARIANTS[variant], { color: colors[tone] }, style]} />;
}
