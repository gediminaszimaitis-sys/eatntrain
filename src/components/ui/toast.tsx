import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { lt } from '@/i18n/lt';
import { RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Button } from './button';
import { Text } from './text';

type Props = {
  /** `null`: nothing is shown. */
  text: string | null;
  /** The action's words; default "Atšaukti". The action shows only when `onAction` is given. */
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
  bottom?: number;
  /** Milliseconds until it goes away by itself. */
  duration?: number;
};

/** A short message at the bottom, with an optional "Atšaukti" (undo). */
export function Toast({ text, actionLabel, onAction, onDismiss, bottom = SPACE.lg, duration = 8000 }: Props) {
  const t = useTokens();
  useEffect(() => {
    if (text === null) return;
    const id = setTimeout(onDismiss, duration);
    return () => clearTimeout(id);
  }, [text, onDismiss, duration]);
  if (text === null) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.bar, { bottom, backgroundColor: t.color.ink }]}>
      <Text variant="bodyStrong" tone="onInk" style={styles.text}>
        {text}
      </Text>
      {onAction ? (
        <Button
          label={actionLabel ?? lt.common.cancel}
          onPress={() => {
            onAction();
            onDismiss();
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: SPACE.lg, right: SPACE.lg, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, padding: SPACE.md, borderRadius: RADII.card },
  text: { flex: 1 },
});
