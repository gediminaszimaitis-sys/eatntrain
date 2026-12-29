import { Pressable, StyleSheet, View } from 'react-native';

import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';
import { HAIR, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';

/** A recipe found by the search: its name and the tag "Receptas". Opens the recipe (where it is logged). */
export function RecipeRow({ name, onOpen }: { name: string; onOpen: () => void }) {
  const tok = useTokens();
  return (
    <View style={[styles.row, { borderBottomColor: tok.color.line }]}>
      <Pressable accessibilityRole="link" accessibilityLabel={`${lt.recipes.tag}: ${name}`} onPress={onOpen} style={styles.main}>
        <Text variant="bodyStrong" lines={2}>{name}</Text>
        <Tag label={lt.recipes.tag} icon="receptas" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: SPACE.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  main: { minHeight: MIN_TOUCH, justifyContent: 'center', gap: HAIR },
});
