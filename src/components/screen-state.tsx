import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { Button } from './button';
import { Text } from './text';

type Props =
  | { kind: 'loading' }
  | { kind: 'error'; onRetry?: () => void }
  | { kind: 'empty'; title: string; hint: string; actionLabel?: string; onAction?: () => void };

/** One place for the three non-data states every screen must have. */
export function ScreenState(props: Props) {
  const { colors } = useTheme();

  if (props.kind === 'loading') {
    return (
      <View style={styles.box} accessibilityRole="progressbar" accessibilityLabel={lt.states.loading}>
        <ActivityIndicator color={colors.primary} />
        <Text variant="body" tone="textMuted">
          {lt.states.loading}
        </Text>
      </View>
    );
  }

  if (props.kind === 'error') {
    return (
      <View style={styles.box} accessibilityRole="alert">
        <Text variant="h2" tone="danger" style={styles.center}>
          {'⚠ ' + lt.states.errorTitle}
        </Text>
        <Text tone="textMuted" style={styles.center}>
          {lt.states.errorHint}
        </Text>
        {props.onRetry ? <Button label={lt.states.retry} onPress={props.onRetry} /> : null}
      </View>
    );
  }

  return (
    <View style={styles.box}>
      <Text variant="h2" style={styles.center}>
        {props.title}
      </Text>
      <Text tone="textMuted" style={styles.center}>
        {props.hint}
      </Text>
      {props.actionLabel && props.onAction ? <Button label={props.actionLabel} onPress={props.onAction} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: SPACING.sm, padding: SPACING.lg },
  center: { textAlign: 'center' },
});
