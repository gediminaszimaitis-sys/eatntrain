import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { lt } from '@/i18n/lt';
import { HAIR, RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import type { StatusKey } from '@/theme/tokens';
import { Text } from './text';

export const STATUS_ICON: Record<StatusKey, IconName> = { verified: 'patikrinta', estimated: 'ivertinta', unclear: 'neaisku', error: 'klaida' };
export const STATUS_WORD: Record<StatusKey, string> = { verified: lt.status.verified, estimated: lt.status.estimated, unclear: lt.status.unclear, error: lt.ui.statusError };
/** The only four statuses a tag may show: Patikrinta, Įvertinta, Neaišku, Klaida. */
export const STATUS_KEYS = Object.keys(STATUS_ICON) as StatusKey[];

type Props = { status: StatusKey; label?: string; icon?: undefined } | { status?: undefined; label: string; icon: IconName };

/**
 * `status`: one of the four statuses, ALWAYS an icon and a word on the state colour, never colour alone.
 * Without `status`: a NEUTRAL tag (a kind, not a state: "Mano", "Receptas", "Šaltinis"): icon + word in the text colour with a lineStrong frame
 * and no fill, so it never looks like a status.
 */
export function Tag({ status, label, icon }: Props) {
  const t = useTokens();
  if (status) {
    const c = t.state[status];
    return (
      <View style={[styles.tag, { backgroundColor: c.bg, borderColor: c.text }]}>
        <Icon name={STATUS_ICON[status]} size={14} color={c.text} />
        <Text variant="smallStrong" style={[styles.label, { color: c.text }]}>
          {label ?? STATUS_WORD[status]}
        </Text>
      </View>
    );
  }
  return (
    <View style={[styles.tag, styles.neutral, { borderColor: t.color.lineStrong }]}>
      <Icon name={icon as IconName} size={14} color={t.color.text} />
      <Text variant="small" style={styles.label}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, borderWidth: 1, borderRadius: RADII.tag, paddingHorizontal: SPACE.sm, paddingVertical: HAIR, alignSelf: 'flex-start', maxWidth: '100%' },
  // a neutral tag has no fill and a square-cornered, dashed-free thin frame: nothing like the coloured status tags
  neutral: { backgroundColor: 'transparent', borderRadius: 0 },
  label: { flexShrink: 1 },
});
