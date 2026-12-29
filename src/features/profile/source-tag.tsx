import { View } from 'react-native';

import { Tag } from '@/components/tag';
import { sourceTag } from '@/domain/measurements';
import { lt } from '@/i18n/lt';

/** A short TEXT tag for a record that was imported (never colour alone); nothing for one typed by hand. */
export function SourceTag({ source }: { source: string }) {
  const tag = sourceTag(source);
  if (tag === null) return null;
  return (
    <View accessibilityLabel={tag === 'apple_health' ? lt.healthImport.tagAppleAria : lt.healthImport.tagImportedAria}>
      <Tag label={tag === 'apple_health' ? lt.healthImport.tagApple : lt.healthImport.tagImported} icon="atsisiusti" />
    </View>
  );
}
