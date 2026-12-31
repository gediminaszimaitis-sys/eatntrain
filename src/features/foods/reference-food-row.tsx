import { Pressable, StyleSheet, View } from 'react-native';

import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { FoodMacroLine } from './food-macro-line';
import type { ReferenceFood } from '@/domain/reference-food';
import { lt } from '@/i18n/lt';
import { HAIR, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';

export function ReferenceFoodRow({ food, onOpen }: { food: ReferenceFood; onOpen: () => void }) {
  const tok = useTokens();
  return (
    <View style={[styles.row, { borderBottomColor: tok.color.line }]}>
      <Pressable accessibilityRole="link" onPress={onOpen} style={styles.main}>
        <Text variant="bodyStrong" lines={2}>{food.name}</Text>
        {food.source === 'own' ? <Tag label={lt.own.tag} icon="profilis" /> : null}
        <FoodMacroLine food={food} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: SPACE.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  main: { minHeight: MIN_TOUCH, justifyContent: 'center', gap: HAIR },
});
