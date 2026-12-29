import { useRouter } from 'expo-router';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ScreenState } from '@/components/screen-state';
import { Icon } from '@/components/icon';
import { MacroBar } from '@/components/ui/macro-bar';
import { ProgressRing } from '@/components/ui/progress-ring';
import { Text } from '@/components/text';
import type { DayTotals, DiaryEntry } from '@/domain/diary';
import { goalStatus } from '@/domain/nutrition';
import type { Target } from '@/domain/targets';
import { formatGrams, formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { View } from 'react-native';
import { GoalCard } from '@/features/eat/goal-card';
import { kcalStatement, proteinStatement } from '@/features/eat/goal-text';
import type { Load } from './use-load';

/** kcal of the entries the person has not identified ("Neaišku": the AI's guess); they ARE in the sums, and this says how many. */
export function unclearKcal(entries: readonly DiaryEntry[]): { kcal: number; count: number } {
  let kcal = 0;
  let count = 0;
  for (const e of entries) {
    if (e.confidence === 'unclear' && e.kcal !== null) {
      kcal += e.kcal;
      count += 1;
    }
  }
  return { kcal, count };
}

/**
 * Diena: what is left of the day's kcal and protein target. Unknown values are not counted as 0: when some entries have no
 * kcal (or protein) the card says the number is incomplete. "Neaišku" kcal are counted and shown separately.
 */
export function DayGoals({ target, totals, entries, onRetry }: { target: Load<Target | null>; totals: DayTotals; entries: readonly DiaryEntry[]; onRetry: () => void }) {
  const router = useRouter();
  const tk = useTokens();
  if (target.kind === 'loading') return <ScreenState kind="loading" />;
  if (target.kind === 'error') {
    return (
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.sm }}>
          <Icon name="klaida" size={20} color={tk.state.error.text} />
          <Text tone="error" role="alert" style={{ flex: 1 }}>
            {lt.goals.loadFailed}
          </Text>
        </View>
        <Button label={lt.states.retry} variant="secondary" onPress={onRetry} />
      </Card>
    );
  }
  const t = target.data;
  if (!t || (t.kcal === null && t.proteinG === null)) {
    return (
      <Card>
        <Text variant="bodyStrong">{lt.goals.unsetTitle}</Text>
        <Text tone="textMuted">{lt.goals.unsetHint}</Text>
        <Button label={lt.goals.unsetAction} variant="secondary" onPress={() => router.push('/profilis')} />
      </Card>
    );
  }
  const unclear = unclearKcal(entries);
  const kcalMissing = totals.entries - totals.kcal.known;
  const proteinMissing = totals.entries - totals.protein.known;
  const eatenKcal = totals.kcal.sum ?? 0;
  const eatenProtein = totals.protein.sum ?? 0;
  return (
    <>
      {t.kcal !== null ? (
        <GoalCard
          title={lt.day.calories}
          statement={kcalStatement(goalStatus(t.kcal, eatenKcal))}
          detail={lt.goals.eatenOf(formatKcal(eatenKcal), formatKcal(t.kcal))}
          visual={
            <View style={{ alignItems: 'center' }} testID="day-kcal-ring">
              <ProgressRing value={eatenKcal} goal={t.kcal} unit={lt.units.kcal} size={140} on="surface" />
            </View>
          }
          over={eatenKcal > t.kcal}
          reached={eatenKcal === t.kcal}
          notes={[
            kcalMissing > 0 ? lt.goals.incompleteKcal(kcalMissing, totals.entries) : null,
            unclear.count > 0 ? lt.goals.unclearIncluded(formatKcal(unclear.kcal), unclear.count) : null,
          ]}
        />
      ) : null}
      {t.proteinG !== null ? (
        <GoalCard
          title={lt.day.protein}
          statement={proteinStatement(goalStatus(t.proteinG, eatenProtein))}
          detail={lt.goals.eatenOf(formatGrams(eatenProtein), formatGrams(t.proteinG))}
          visual={<MacroBar protein={{ value: eatenProtein, goal: t.proteinG }} />}
          reached={eatenProtein >= t.proteinG}
          notes={[proteinMissing > 0 ? lt.goals.incompleteProtein(proteinMissing, totals.entries) : null]}
        />
      ) : null}
    </>
  );
}
