import { StyleSheet, View, Pressable } from 'react-native';

import { IconButton } from '@/components/button';
import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';
import { MIN_TOUCH, SPACING } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';
import type { MockFood } from '@/mock/foods';

type Props = {
  food: MockFood;
  subtitle: string;
  onOpen: () => void;
  /** Shows a "+" button that logs the usual amount. */
  onAdd?: () => void;
  addLabel?: string;
  showSource?: boolean;
};

export function FoodRow({ food, subtitle, onOpen, onAdd, addLabel, showSource }: Props) {
  const tok = useTokens();
  return (
    <View style={[styles.row, { borderBottomColor: tok.color.line }]}>
      <Pressable accessibilityRole="link" onPress={onOpen} style={styles.main}>
        <Text variant="strong" lines={2}>
          {food.name}
        </Text>
        <Text variant="caption" tone="textMuted">
          {subtitle}
        </Text>
        {showSource ? (
          <View style={styles.tags}>
            <Tag label={lt.foods.sources[food.source]} icon="biblioteka" />
            {food.kind === 'recipe' ? <Tag label={lt.foods.recipe} icon="receptas" /> : null}
          </View>
        ) : null}
      </Pressable>
      {onAdd ? <IconButton icon="irasyti" label={addLabel ?? lt.log.addAria} onPress={onAdd} variant="filled" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  main: { flex: 1, minHeight: MIN_TOUCH, justifyContent: 'center', gap: 2 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs, marginTop: 2 },
});
