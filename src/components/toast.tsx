import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { lt } from '@/i18n/lt';
import { RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Button } from './button';
import { Text } from './text';

/** `warning`: something did not work (warning icon instead of the tick); `actionLabel`: the button's words (default "Atšaukti"). */
export type ToastMessage = { text: string; onUndo?: () => void; actionLabel?: string; warning?: boolean };

type Props = {
  /** `null`: nothing is shown. */
  message: ToastMessage | null;
  onDismiss: () => void;
  /** Distance from the bottom of the screen area. */
  bottom?: number;
  /** Auto-hide delay in ms. */
  duration?: number;
};

/** A short message at the bottom, with an optional "Atšaukti" (undo). Same behaviour as the old Snackbar. */
export function Toast({ message, onDismiss, bottom = SPACE.lg, duration = 8000 }: Props) {
  const t = useTokens();
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(onDismiss, duration);
    return () => clearTimeout(id);
  }, [message, onDismiss, duration]);

  if (!message) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.bar, { bottom, backgroundColor: t.color.ink }]}>
      <Icon name={message.warning ? 'ispejimas' : 'patikrinta'} size={20} color={t.color.onInk} />
      <Text variant="bodyStrong" tone="onInk" style={styles.text}>
        {message.text}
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
  bar: { position: 'absolute', left: SPACE.lg, right: SPACE.lg, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, padding: SPACE.sm, paddingLeft: SPACE.md, borderRadius: RADII.card },
  text: { flex: 1 },
});
