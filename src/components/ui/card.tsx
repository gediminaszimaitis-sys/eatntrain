import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTokens();
  return <View style={[styles.card, { backgroundColor: t.color.surface, borderColor: t.color.line }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: RADII.card, padding: SPACE.lg, gap: SPACE.md },
});
