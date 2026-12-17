import type { ComponentRef, Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { MIN_TOUCH, RADIUS, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { Text } from './text';

type Props = Omit<TextInputProps, 'style'> & { label: string; error?: string; hideLabel?: boolean; ref?: Ref<ComponentRef<typeof TextInput>> };

export function TextField({ label, error, hideLabel, multiline, ref, ...rest }: Props) {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap}>
      {hideLabel ? null : (
        <Text variant="captionStrong" tone="textMuted">
          {label}
        </Text>
      )}
      <TextInput
        {...rest}
        ref={ref}
        multiline={multiline}
        accessibilityLabel={label}
        placeholderTextColor={colors.textMuted}
        style={[
          styles.input,
          multiline && styles.multiline,
          {
            color: colors.text,
            backgroundColor: colors.surface,
            borderColor: error ? colors.danger : colors.border,
            borderWidth: error ? 2 : 1,
          },
        ]}
      />
      {error ? (
        <Text variant="caption" tone="danger" role="alert">
          {'⚠ ' + error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACING.xs },
  input: { minHeight: MIN_TOUCH, borderRadius: RADIUS, paddingHorizontal: SPACING.md, fontSize: 16 },
  multiline: { minHeight: 96, paddingTop: SPACING.sm, textAlignVertical: 'top' },
});
