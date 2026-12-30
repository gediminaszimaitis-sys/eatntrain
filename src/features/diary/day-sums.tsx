import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { unverifiedKcal, type DayTotals, type DiaryEntry, type Sum } from '@/domain/diary';
import { formatKcal, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

const valueText = (sum: Sum, unit: string, decimals: number) =>
  sum.sum === null ? lt.live.unknownSum : `${formatNumber(sum.sum, decimals)} ${unit}`;

/** One line of the day's sums: the name, how much of it is known (only when not all) and the known sum. */
export function SumRow({ label, sum, unit, decimals = 1 }: { label: string; sum: Sum; unit: string; decimals?: number }) {
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text variant="bodyStrong">{label}</Text>
        {sum.known < sum.total ? (
          <Text variant="small" tone="textMuted">
            {lt.live.knownOf(sum.known, sum.total)}
          </Text>
        ) : null}
      </View>
      <Text variant="bodyStrong">{valueText(sum, unit, decimals)}</Text>
    </View>
  );
}

/** "Dienos sumos": kcal, B, R, A with how much is known, and whether every entry is verified. */
export function Totals({ totals, entries }: { totals: DayTotals; entries: DiaryEntry[] }) {
  const tok = useTokens();
  const unverified = unverifiedKcal(entries);
  const hasUnverified = unverified.kcal > 0 || unverified.unknown > 0;
  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {lt.live.sumsTitle}
      </Text>
      <SumRow label={lt.day.calories} sum={totals.kcal} unit="kcal" decimals={0} />
      <SumRow label={lt.day.protein} sum={totals.protein} unit="g" />
      <SumRow label={lt.day.fat} sum={totals.fat} unit="g" />
      <SumRow label={lt.day.carbs} sum={totals.carbs} unit="g" />
      <View style={styles.oneLine}>
        <Icon name={hasUnverified ? 'neaisku' : 'patikrinta'} size={22} color={hasUnverified ? tok.state.unclear.text : tok.color.primary} />
        <Text variant="bodyStrong" tone={hasUnverified ? 'unclear' : 'primary'}>
          {hasUnverified
            ? [unverified.kcal > 0 ? lt.live.unverifiedLine(formatKcal(unverified.kcal)) : null, unverified.unknown > 0 ? lt.live.unverifiedUnknown(unverified.unknown) : null]
                .filter(Boolean)
                .join(' · ')
            : lt.day.allVerified}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  oneLine: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, minHeight: 28 },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  flex: { flex: 1 },
});
