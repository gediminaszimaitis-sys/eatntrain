import { Pressable, StyleSheet, View } from 'react-native';

import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';
import { MIN_TOUCH, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

/** A recipe found by the search: its name and the tag "Receptas". Opens the recipe (where it is logged). */
export function RecipeRow({ name, onOpen }: { name: string; onOpen: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, { borderBottomColor: colors.border }]}>
      <Pressable accessibilityRole="link" accessibilityLabel={`${lt.recipes.tag}: ${name}`} onPress={onOpen} style={styles.main}>
        <Text variant="strong">{name}</Text>
        <Tag label={lt.recipes.tag} icon="restaurant-outline" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: SPACING.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  main: { minHeight: MIN_TOUCH, justifyContent: 'center', gap: 2 },
});
