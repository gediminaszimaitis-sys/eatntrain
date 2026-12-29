import { StyleSheet, View, Pressable } from 'react-native';

import { IconButton } from '@/components/button';
import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';
import { HAIR, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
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
        <Text variant="bodyStrong" lines={2}>
          {food.name}
        </Text>
        <Text variant="small" tone="textMuted">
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
    gap: SPACE.sm,
    paddingVertical: SPACE.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  main: { flex: 1, minHeight: MIN_TOUCH, justifyContent: 'center', gap: HAIR },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs, marginTop: HAIR },
});
