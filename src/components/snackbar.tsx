import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { lt } from '@/i18n/lt';
import { RADIUS, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { Button } from './button';
import { Text } from './text';

/** `warning`: something did not work (⚠ instead of ✓); `actionLabel`: the button's words (default "Atšaukti"). */
export type SnackbarMessage = { text: string; onUndo?: () => void; actionLabel?: string; warning?: boolean };

type Props = {
  message: SnackbarMessage | null;
  onDismiss: () => void;
  /** Distance from the bottom of the screen area. */
  bottom?: number;
  /** Auto-hide delay in ms. */
  duration?: number;
};

export function Snackbar({ message, onDismiss, bottom = SPACING.md, duration = 8000 }: Props) {
  const { colors } = useTheme();
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDismiss, duration);
    return () => clearTimeout(t);
  }, [message, onDismiss, duration]);

  if (!message) return null;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.bar, { bottom, backgroundColor: colors.text }]}
    >
      <Text variant="strong" style={[styles.text, { color: colors.background }]}>
        {(message.warning ? '⚠ ' : '✓ ') + message.text}
      </Text>
      {message.onUndo ? (
        <Button
          label={message.actionLabel ?? lt.common.cancel}
          variant="secondary"
          onPress={() => {
            message.onUndo?.();
            onDismiss();
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: SPACING.md,
    right: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.sm,
    paddingLeft: SPACING.md,
    borderRadius: RADIUS,
  },
  text: { flex: 1 },
});
