import { Card } from '@/components/card';
import { Notice } from '@/components/notice';
import { Text } from '@/components/text';
import { plausibilityWarnings, type PlausibilityWarning } from '@/domain/plausibility';
import { foodBasis, type ReferenceFood } from '@/domain/reference-food';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';

/** The warnings for the numbers of a product of any source (USDA, own, Open Food Facts); none when all known numbers fit together. */
export function foodWarnings(food: ReferenceFood): PlausibilityWarning[] {
  const alcohol = food.off ? food.off.alcoholG : food.own ? food.own.alcohol : null;
  return plausibilityWarnings({ ...food.per100 }, { basis: foodBasis(food), alcoholG: alcohol });
}

const lineOf = (w: PlausibilityWarning): string => {
  switch (w.kind) {
    case 'kcal-mismatch':
      return lt.own.warn.kcal(formatNumber(w.kcal, 0), formatNumber(w.expectedLow, 0), formatNumber(w.expectedHigh, 0));
    case 'sugar-over-carbs':
      return lt.own.warn.sugar;
    case 'sat-over-fat':
      return lt.own.warn.sat;
    case 'macros-over-100':
      return lt.own.warn.macros(formatNumber(w.sum, 1), w.unit);
  }
};

/** One warning card for every source: a title with its sign (not colour alone), one sentence per problem, and that nothing was changed. */
export function PlausibilityCard({ food }: { food: ReferenceFood }) {
  const warns = foodWarnings(food);
  if (warns.length === 0) return null;
  return (
    <Card>
      <Notice variant="h2" role="alert" testID="plausibility-warning">{lt.own.warn.title}</Notice>
      {warns.map((w) => (
        <Text key={w.kind}>{lineOf(w)}</Text>
      ))}
      <Text variant="small" tone="textMuted">{lt.product.warnHint}</Text>
    </Card>
  );
}
