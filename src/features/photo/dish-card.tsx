import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { validDishName, type DishTotals } from '@/domain/dish';
import type { KnownSum } from '@/domain/nutrition';
import { formatKcal, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { StatusTag } from '@/features/eat/status-tag';
import { SPACING } from '@/theme/layout';

const sumText = (s: KnownSum, unit: string, decimals: number) => (s.sum === null ? lt.common.unknown : `${formatNumber(s.sum, decimals)} ${unit}`);

type Props = {
  name: string;
  totals: DishTotals;
  onRename: (name: string) => void;
  /** Some part still has no amount: the sums are not complete and the parts are shown at once. */
  needsAttention: boolean;
  /** More content for the card (the save-as-recipe button comes here later). */
  extra?: ReactNode;
  /** The parts, each editable as a normal line. */
  children: ReactNode;
};

/**
 * A prepared dish: one card with the sums of its parts (weight, kcal, protein, fat, carbs), the weakest tag of its parts and
 * "Rodyti sudėtį", which shows the parts under it. Nothing is counted here: every number is the sum of the parts' own values.
 */
export function DishCard({ name, totals, onRename, needsAttention, extra, children }: Props) {
  const [open, setOpen] = useState<boolean | null>(null);
  const shown = open ?? needsAttention;
  const kcal = totals.kcal;
  return (
    <View style={styles.wrap} accessibilityLabel={lt.dish.cardAria(name)}>
      <Card>
        <View style={styles.titleRow}>
          <Text variant="captionStrong" tone="textMuted" style={styles.flex}>
            {`${lt.dish.kind} · ${lt.dish.parts(totals.parts)}`}
          </Text>
          <StatusTag status={totals.status} />
        </View>
        <TextField label={lt.dish.nameLabel} value={name} onChangeText={onRename} maxLength={80} error={validDishName(name) ? undefined : lt.dish.nameError} />
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text variant="strong">{lt.dish.weight}</Text>
            {totals.grams.known < totals.grams.total ? <Text variant="caption" tone="textMuted">{lt.dish.weightKnown(totals.grams.known, totals.grams.total)}</Text> : null}
            {totals.ml !== null ? <Text variant="caption" tone="textMuted">{lt.dish.mlExtra(`${formatNumber(totals.ml, 1)} ml`)}</Text> : null}
          </View>
          <Text variant="strong">{totals.grams.sum === null ? lt.common.unknown : `${formatNumber(totals.grams.sum, 1)} g`}</Text>
        </View>
        <Sum label={lt.day.calories} sum={kcal} text={kcal.sum === null ? lt.common.unknown : `${formatKcal(Math.round(kcal.sum))}`} />
        <Sum label={lt.day.protein} sum={totals.protein} text={sumText(totals.protein, 'g', 1)} />
        <Sum label={lt.day.fat} sum={totals.fat} text={sumText(totals.fat, 'g', 1)} />
        <Sum label={lt.day.carbs} sum={totals.carbs} text={sumText(totals.carbs, 'g', 1)} />
        <Text variant="caption" tone="textMuted">{lt.dish.worst}</Text>
        {needsAttention && !shown ? <Text variant="caption" tone="warning" role="alert">{lt.dish.needsAttention}</Text> : null}
        <Button
          label={shown ? lt.dish.hideParts : lt.dish.showParts}
          accessibilityLabel={shown ? lt.dish.hidePartsAria(name) : lt.dish.showPartsAria(name)}
          variant="secondary"
          onPress={() => setOpen(!shown)}
          fullWidth
        />
        {extra}
      </Card>
      {shown ? <View style={styles.parts}>{children}</View> : null}
    </View>
  );
}

function Sum({ label, sum, text }: { label: string; sum: KnownSum; text: string }) {
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text variant="strong">{label}</Text>
        {sum.known < sum.total ? <Text variant="caption" tone="textMuted">{lt.dish.totalKnown(sum.known, sum.total)}</Text> : null}
      </View>
      <Text variant="strong">{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACING.sm },
  flex: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  parts: { gap: SPACING.sm, paddingLeft: SPACING.md },
});
