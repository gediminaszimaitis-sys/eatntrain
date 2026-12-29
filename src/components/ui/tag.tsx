import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { lt } from '@/i18n/lt';
import { RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import type { StatusKey } from '@/theme/tokens';
import { Text } from './text';

const ICON: Record<StatusKey, IconName> = { verified: 'patikrinta', estimated: 'ivertinta', unclear: 'neaisku', error: 'klaida' };
const WORD: Record<StatusKey, string> = { verified: lt.status.verified, estimated: lt.status.estimated, unclear: lt.status.unclear, error: lt.ui.statusError };

/** A status: ALWAYS an icon and a word, never colour alone. */
export function Tag({ status, label }: { status: StatusKey; label?: string }) {
  const t = useTokens();
  const c = t.state[status];
  return (
    <View style={[styles.tag, { backgroundColor: c.bg, borderColor: c.text }]}>
      <Icon name={ICON[status]} size={14} color={c.text} />
      <Text variant="smallStrong" style={{ color: c.text }}>
        {label ?? WORD[status]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, borderWidth: 1, borderRadius: RADII.tag, paddingHorizontal: SPACE.sm, paddingVertical: 2, alignSelf: 'flex-start' },
});
