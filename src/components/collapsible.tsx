import { Ionicons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { MIN_TOUCH, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { Card } from './card';
import { Text } from './text';

type Props = { title: string; children: ReactNode; initiallyOpen?: boolean };

export function Collapsible({ title, children, initiallyOpen = false }: Props) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={styles.header}
      >
        <Text variant="strong" style={styles.title}>
          {title}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={22} color={colors.text} />
      </Pressable>
      {open ? <View style={styles.body}>{children}</View> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  title: { flex: 1 },
  body: { gap: SPACING.sm },
});
