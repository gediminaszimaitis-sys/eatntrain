import { Text } from '@/components/text';
import { MACRO_LETTER } from '@/components/ui/macro-chip';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';

const NBSP = '\u00A0';

export type MacroLineMarks = { kcal?: string; protein?: string; fat?: string; carbs?: string };

type Props = {
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  /** "100 g", "100 ml", "180 g": what the numbers are for. */
  prefix?: string;
  /** Open Food Facts marks ("<", "~") written before a number; they are never dropped. */
  marks?: MacroLineMarks;
  testID?: string;
};

const grams = (v: number | null, mark = '') => (v === null ? lt.dayHeader.unknownValue : `${mark}${formatNumber(v, 1)}`);
const gramsSpoken = (v: number | null, mark = '') => (v === null ? lt.common.unknown : `${mark}${formatNumber(v, 1)} ${lt.units.g}`);

/**
 * ONE line "kcal + B / R / A" for a food (the same order and letters as the meal sums: kcal, B, R, A).
 * Unknown is "–" (said as "nežinoma"), never 0. Carbohydrates are the ones without fibre, as everywhere else.
 * Letter and number are tied with a non-breaking space, so the line wraps between the parts and never inside one.
 */
export function MacroLine({ kcal, protein, fat, carbs, prefix, marks: given = {}, testID }: Props) {
  // "< 0,1" must not break after the sign
  const marks: MacroLineMarks = Object.fromEntries(Object.entries(given).map(([k, m]) => [k, m.replace(' ', NBSP)]));
  const kcalText = kcal === null ? lt.macroLine.kcalUnknown : `${marks.kcal ?? ''}${formatNumber(kcal, 0)}${NBSP}${lt.units.kcal}`;
  const parts = [
    kcalText,
    `${MACRO_LETTER.protein}${NBSP}${grams(protein, marks.protein)}`,
    `${MACRO_LETTER.fat}${NBSP}${grams(fat, marks.fat)}`,
    `${MACRO_LETTER.carbs}${NBSP}${grams(carbs, marks.carbs)}`,
  ];
  const spokenKcal = kcal === null ? lt.macroLine.spokenKcalUnknown : `${marks.kcal ?? ''}${formatNumber(kcal, 0)} ${lt.units.kcal}`;
  return (
    <Text
      variant="small"
      tone="textMuted"
      testID={testID}
      accessibilityLabel={lt.macroLine.spoken(prefix ?? null, spokenKcal, gramsSpoken(protein, marks.protein), gramsSpoken(fat, marks.fat), gramsSpoken(carbs, marks.carbs))}
    >
      {prefix ? `${prefix.replace(' ', NBSP)}: ` : ''}
      {parts.join(' · ')}
    </Text>
  );
}
