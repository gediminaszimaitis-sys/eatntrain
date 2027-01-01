import { Pressable, StyleSheet, View } from 'react-native';

import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { TranslatedMark } from './translated-mark';
import { displayName } from '@/domain/translated-name';
import { FoodMacroLine } from './food-macro-line';
import type { ReferenceFood } from '@/domain/reference-food';
import { lt } from '@/i18n/lt';
import { HAIR, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';

export function ReferenceFoodRow({ food, onOpen }: { food: ReferenceFood; onOpen: () => void }) {
  const tok = useTokens();
  // an Open Food Facts product may carry an automatic Lithuanian name; others never do
  const shown = food.source === 'off' ? displayName(food.name, food.nameLtAuto) : { title: food.name, original: null };
  return (
    <View style={[styles.row, { borderBottomColor: tok.color.line }]}>
      <Pressable
        accessibilityRole="link"
        {...(shown.original !== null ? { accessibilityLabel: lt.off.translatedLabel(shown.title, shown.original) } : {})}
        onPress={onOpen}
        style={styles.main}
      >
        <Text variant="bodyStrong" lines={2}>{shown.title}</Text>
        {shown.original !== null ? <TranslatedMark original={shown.original} compact /> : null}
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
