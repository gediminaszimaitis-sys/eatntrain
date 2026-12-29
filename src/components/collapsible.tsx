import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { MIN_TOUCH } from '@/theme/layout';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Card } from './card';
import { Text } from './text';

type Props = { title: string; children: ReactNode; initiallyOpen?: boolean };

export function Collapsible({ title, children, initiallyOpen = false }: Props) {
  const t = useTokens();
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)} style={styles.header}>
        <Text variant="bodyStrong" style={styles.title}>
          {title}
        </Text>
        <Icon name={open ? 'aukstyn' : 'zemyn'} size={22} color={t.color.text} />
      </Pressable>
      {open ? <View style={styles.body}>{children}</View> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  title: { flex: 1 },
  body: { gap: SPACE.sm },
});
