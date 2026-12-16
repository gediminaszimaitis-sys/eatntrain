import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { lt } from '@/i18n/lt';
import { MIN_TOUCH, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

type Props =
  | { kind: 'loading' }
  | { kind: 'error'; onRetry?: () => void }
  | { kind: 'empty'; title: string; hint: string };

/** One place for the three non-data states every screen must have. */
export function ScreenState(props: Props) {
  const { colors } = useTheme();

  if (props.kind === 'loading') {
    return (
      <View style={styles.box} accessibilityRole="progressbar" accessibilityLabel={lt.states.loading}>
        <ActivityIndicator color={colors.primary} />
        <Text style={[styles.hint, { color: colors.textMuted }]}>{lt.states.loading}</Text>
      </View>
    );
  }

  if (props.kind === 'error') {
    return (
      <View style={styles.box} accessibilityRole="alert">
        <Text style={[styles.title, { color: colors.danger }]}>{'⚠ ' + lt.states.errorTitle}</Text>
        <Text style={[styles.hint, { color: colors.textMuted }]}>{lt.states.errorHint}</Text>
        {props.onRetry ? (
          <Pressable
            accessibilityRole="button"
            onPress={props.onRetry}
            style={[styles.button, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.buttonText, { color: colors.onPrimary }]}>{lt.states.retry}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.box}>
      <Text style={[styles.title, { color: colors.text }]}>{props.title}</Text>
      <Text style={[styles.hint, { color: colors.textMuted }]}>{props.hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: SPACING.sm, padding: SPACING.lg },
  title: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
  hint: { fontSize: 15, textAlign: 'center' },
  button: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
    borderRadius: 8,
    marginTop: SPACING.sm,
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
});
