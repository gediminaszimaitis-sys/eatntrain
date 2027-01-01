import { StyleSheet, View } from 'react-native';

import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';
import { HAIR } from '@/theme/shapes';

/**
 * The sign that a product name was translated by the app: a tag (icon + words, never colour alone) and the original name in small muted text.
 * `compact` (lists): the original is one line with "…" at the end; otherwise (product page) it wraps.
 */
export function TranslatedMark({ original, compact = false }: { original: string; compact?: boolean }) {
  return (
    <View style={styles.box}>
      <Tag label={lt.off.translatedTag} icon="vertimas" />
      <Text variant="small" tone="textMuted" lines={compact ? 1 : undefined}>
        {lt.off.originalLine(original)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: HAIR, alignSelf: 'stretch' } });
