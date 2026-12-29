import { View, StyleSheet } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Text } from '@/components/text';
import { Notice } from '@/components/notice';
import type { DiaryEntry } from '@/domain/diary';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import { dayWord, entryAmountText } from './describe';

/**
 * The same submit id was already used for something else. A second entry is NOT made: the person sees the
 * existing one and keeps it or corrects it.
 */
export function ConflictCard({ existing, today, onKeep, onFix }: { existing: DiaryEntry | null; today: string; onKeep: () => void; onFix?: () => void }) {
  return (
    <Card>
      <View accessibilityRole="alert" style={styles.box}>
        <Notice variant="h2">{lt.live.conflictTitle}</Notice>
        <Text tone="textMuted">{lt.live.conflictHint}</Text>
        {existing ? (
          <Text variant="strong">{lt.live.conflictExisting(existing.name, entryAmountText(existing), lt.meals[existing.meal], dayWord(existing.localDate, today))}</Text>
        ) : null}
        <View style={styles.actions}>
          <Button label={lt.live.conflictKeep} variant="secondary" onPress={onKeep} />
          {existing && onFix ? <Button label={lt.live.conflictFix} onPress={onFix} /> : null}
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  box: { gap: SPACING.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
