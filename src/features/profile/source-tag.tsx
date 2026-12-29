import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { sourceTag } from '@/domain/measurements';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';

/** A short TEXT tag for a record that was imported (never colour alone); nothing for one typed by hand. */
export function SourceTag({ source }: { source: string }) {
  const tok = useTokens();
  const tag = sourceTag(source);
  if (tag === null) return null;
  return (
    <View style={[styles.tag, { borderColor: tok.color.line }]} accessibilityLabel={tag === 'apple_health' ? lt.healthImport.tagAppleAria : lt.healthImport.tagImportedAria}>
      <Text variant="caption" tone="textMuted">
        {tag === 'apple_health' ? lt.healthImport.tagApple : lt.healthImport.tagImported}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { borderWidth: 1, borderRadius: 8, paddingHorizontal: SPACING.sm, paddingVertical: 2 },
});
