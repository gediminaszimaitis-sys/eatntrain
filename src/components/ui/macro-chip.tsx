import { StyleSheet, View } from 'react-native';

import { lt } from '@/i18n/lt';
import { HAIR, RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import type { MacroKey } from '@/theme/tokens';
import { Text } from '../text';

export const MACRO_LETTER: Record<MacroKey, string> = { protein: lt.ui.macroLetter.protein, fat: lt.ui.macroLetter.fat, carbs: lt.ui.macroLetter.carbs };
export const MACRO_WORD: Record<MacroKey, string> = { protein: lt.day.protein, fat: lt.day.fat, carbs: lt.day.carbs };

/** B / R / A with the value: the letter says which macro, so colour is only a help. */
export function MacroChip({ macro, value }: { macro: MacroKey; value: string }) {
  const t = useTokens();
  return (
    <View accessible accessibilityLabel={`${MACRO_WORD[macro]} ${value}`} style={[styles.chip, { borderColor: t.color.lineStrong, backgroundColor: t.color.surface }]}>
      <Text variant="smallStrong" style={{ color: t.macro[macro].text }}>
        {MACRO_LETTER[macro]}
      </Text>
      <Text variant="number">{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, borderWidth: 1, borderRadius: RADII.tag, paddingHorizontal: SPACE.sm, paddingVertical: HAIR, alignSelf: 'flex-start' },
});
