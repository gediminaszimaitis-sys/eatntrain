import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { Text, toneColor, type TextTone, type TextVariant } from '@/components/text';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

export type NoticeTone = 'danger' | 'warning' | 'text' | 'ok';

type Props = {
  children: ReactNode;
  /** `danger`: it failed; `warning`: take care; `ok`: it worked; `text`: a neutral note that still needs a sign. */
  tone?: NoticeTone;
  variant?: TextVariant;
  /** Another icon than the one of the tone. */
  icon?: IconName;
  role?: 'alert' | 'status';
  testID?: string;
  style?: StyleProp<ViewStyle>;
};

const ICON_OF: Record<NoticeTone, IconName> = { danger: 'klaida', warning: 'ispejimas', ok: 'patikrinta', text: 'ispejimas' };

/**
 * A message with its sign: ONE icon in front of the words (never a "⚠ " or "✓ " typed into the text, which would double the sign
 * and read badly aloud). The icon is decoration for screen readers; the words carry the meaning. Colours come from the tokens.
 */
export function Notice({ children, tone = 'text', variant = 'body', icon, role, testID, style }: Props) {
  const t = useTokens();
  const textTone: TextTone = tone === 'ok' ? 'text' : tone;
  const lineHeight = variant === 'h2' ? 26 : variant === 'small' || variant === 'caption' ? 18 : 24;
  return (
    <View role={role} testID={testID} style={[styles.row, style]}>
      <View style={{ height: lineHeight, justifyContent: 'center' }}>
        <Icon name={icon ?? ICON_OF[tone]} size={variant === 'small' || variant === 'caption' ? 16 : 20} color={toneColor(t, textTone)} />
      </View>
      <Text variant={variant} tone={textTone} style={styles.text}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.sm },
  text: { flex: 1, minWidth: 0 },
});
