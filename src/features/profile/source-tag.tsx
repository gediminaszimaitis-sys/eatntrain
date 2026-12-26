import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { sourceTag } from '@/domain/measurements';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

/** A short TEXT tag for a record that was imported (never colour alone); nothing for one typed by hand. */
export function SourceTag({ source }: { source: string }) {
  const { colors } = useTheme();
  const tag = sourceTag(source);
  if (tag === null) return null;
  return (
    <View style={[styles.tag, { borderColor: colors.border }]} accessibilityLabel={tag === 'apple_health' ? lt.healthImport.tagAppleAria : lt.healthImport.tagImportedAria}>
      <Text variant="caption" tone="textMuted">
        {tag === 'apple_health' ? lt.healthImport.tagApple : lt.healthImport.tagImported}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { borderWidth: 1, borderRadius: 8, paddingHorizontal: SPACING.sm, paddingVertical: 2 },
});
