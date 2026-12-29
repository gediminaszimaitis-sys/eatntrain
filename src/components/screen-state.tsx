import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { lt } from '@/i18n/lt';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Button } from './button';
import { Text } from './text';

type Props =
  | { kind: 'loading' }
  | { kind: 'error'; onRetry?: () => void }
  | { kind: 'empty'; title: string; hint: string; actionLabel?: string; onAction?: () => void; icon?: IconName };

/** One place for the three non-data states every screen must have: each with an icon (or a spinner) and words. */
export function ScreenState(props: Props) {
  const t = useTokens();

  if (props.kind === 'loading') {
    return (
      <View style={styles.box} accessibilityRole="progressbar" accessibilityLabel={lt.states.loading}>
        <ActivityIndicator color={t.color.primary} />
        <Text variant="body" tone="textMuted">
          {lt.states.loading}
        </Text>
      </View>
    );
  }

  if (props.kind === 'error') {
    return (
      <View style={styles.box} accessibilityRole="alert">
        <Icon name="klaida" size={32} color={t.state.error.text} />
        <Text variant="h2" tone="error" style={styles.center}>
          {lt.states.errorTitle}
        </Text>
        <Text tone="textMuted" style={styles.center}>
          {lt.states.errorHint}
        </Text>
        {props.onRetry ? <Button label={lt.states.retry} onPress={props.onRetry} /> : null}
      </View>
    );
  }

  // a state that is a problem (no connection, no permission, a failure) shows the error icon and colour
  const problem = props.icon === 'klaida';
  return (
    <View style={styles.box} accessibilityRole={problem ? 'alert' : undefined}>
      <Icon name={props.icon ?? 'paieska'} size={32} color={problem ? t.state.error.text : t.color.textMuted} />
      <Text variant="h2" tone={problem ? 'error' : 'text'} style={styles.center}>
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
  box: { alignItems: 'center', gap: SPACE.sm, padding: SPACE.lg },
  center: { textAlign: 'center' },
});
