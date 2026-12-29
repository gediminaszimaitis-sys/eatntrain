import { useState, type ComponentRef, type Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { Icon } from '@/components/icon';
import { HEIGHTS, RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { typeStyle } from '@/theme/typography';
import { useCustomFonts } from '@/theme/use-font-gate';
import { Text } from './text';

type Props = Omit<TextInputProps, 'style'> & { label: string; error?: string; hideLabel?: boolean; ref?: Ref<ComponentRef<typeof TextInput>> };

export function TextField({ label, error, hideLabel, multiline, ref, onFocus, onBlur, ...rest }: Props) {
  const t = useTokens();
  const custom = useCustomFonts();
  const [focused, setFocused] = useState(false);
  const border = error ? t.state.error.text : focused ? t.color.primary : t.color.lineStrong;
  return (
    <View style={styles.wrap}>
      {hideLabel ? null : (
        <Text variant="smallStrong" tone="textMuted">
          {label}
        </Text>
      )}
      <TextInput
        {...rest}
        ref={ref}
        multiline={multiline}
        accessibilityLabel={label}
        placeholderTextColor={t.color.textMuted}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[
          styles.input,
          typeStyle('body', custom),
          multiline && styles.multiline,
          { color: t.color.text, backgroundColor: t.color.surface, borderColor: border, borderWidth: error || focused ? 2 : 1.5 },
        ]}
      />
      {error ? (
        <View accessible style={styles.error} accessibilityRole="alert" role="alert">
          <Icon name="klaida" size={16} color={t.state.error.text} />
          <Text variant="small" tone="error" style={styles.flex}>
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACE.xs },
  input: { minHeight: HEIGHTS.touch + 4, borderRadius: RADII.button, paddingHorizontal: SPACE.lg },
  multiline: { minHeight: 96, paddingTop: SPACE.sm, textAlignVertical: 'top' },
  error: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs },
  flex: { flex: 1 },
});
