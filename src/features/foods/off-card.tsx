import { Linking, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { Notice } from '@/components/notice';
import { offWarnings } from '@/domain/off-warnings';
import { showBarcode } from '@/domain/barcode';
import type { OffFood } from '@/domain/off-food';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';

const day = (iso: string) => iso.slice(0, 10);

/** Which note belongs to a "refresh did not happen" reason. */
const reasonText = (r: string | null): string => {
  const t = lt.off.staleReason as Record<string, string>;
  return r && t[r] ? t[r] : t.other;
};

/**
 * Where an Open Food Facts product comes from: the source and its date, the link, the licence, a warning when the numbers do not
 * fit together, and the way to make the person's own product from the label (which has priority over this one and takes no number from it).
 */
export function OffCard({ food, carry }: { food: OffFood; carry: Record<string, string> }) {
  const router = useRouter();
  const meta = food.off;
  // no kcal: the label photo is the main button here, and the text says the day's total will be incomplete without it
  const noKcal = food.per100.kcal === null;
  const warns = offWarnings({ ...food.per100 }, food.off.alcoholG);
  const goLabel = () =>
    router.push({
      pathname: '/mano-produktas',
      // only the name, the maker and the code go on: never a number from Open Food Facts
      params: { kodas: meta.barcode, nuo: 'etikete', vardas: food.name, ...(meta.brand ? { gamintojas: meta.brand } : {}), ...carry },
    });
  return (
    <>
      {noKcal ? (
        <Card>
          <Notice variant="h2" role="alert">{lt.off.noKcalTitle}</Notice>
          <Text>{lt.off.noKcalHint}</Text>
          <Button label={lt.off.wrongButton} icon="nuotrauka" onPress={() => goLabel()} fullWidth />
        </Card>
      ) : null}
      {warns.length > 0 ? (
        <Card>
          <Notice variant="h2" role="alert">{lt.off.warnTitle}</Notice>
          {warns.map((w) => (
            <Text key={w.kind}>
              {w.kind === 'kcal-mismatch'
                ? lt.own.warn.kcal(formatNumber(w.kcal, 0), formatNumber(w.expectedLow, 0), formatNumber(w.expectedHigh, 0))
                : w.kind === 'sugar-over-carbs'
                  ? lt.own.warn.sugar
                  : lt.own.warn.sat}
            </Text>
          ))}
        </Card>
      ) : null}
      <Card>
        <Tag label={lt.off.tag} icon="pasaulis" />
        <Text variant="h2">{lt.off.cardTitle}</Text>
        {meta.brand ? <Text tone="textMuted">{meta.brand}</Text> : null}
        <Text accessibilityLabel={lt.scan.codeLine(meta.barcode)}>{lt.off.barcodeLine(showBarcode(meta.barcode))}</Text>
        <Text>{lt.off.estimated}</Text>
        <Text tone="textMuted">{lt.off.takenOn(day(meta.importedAt))}</Text>
        {meta.stale ? (
          <Notice role="alert" tone="warning">
            {(meta.refresh ? lt.off.stale(day(meta.importedAt)) + ' ' + reasonText(meta.refresh) : lt.off.oldCopy(day(meta.importedAt)))}
          </Notice>
        ) : null}
        <Text variant="caption" tone="textMuted">{lt.off.license}</Text>
        <View style={styles.actions}>
          <Button label={lt.off.sourceLink} icon="isore" variant="secondary" onPress={() => void Linking.openURL(meta.sourceUrl)} fullWidth />
        </View>
      </Card>
      <Card>
        <Text tone="textMuted">{lt.off.wrongHint}</Text>
        <Button label={lt.off.wrongButton} icon="nuotrauka" variant="secondary" onPress={() => goLabel()} fullWidth />
      </Card>
    </>
  );
}

const styles = StyleSheet.create({ actions: { gap: SPACING.sm } });
