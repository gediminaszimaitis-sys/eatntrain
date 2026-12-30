import { BottomSheet } from '@/components/ui/bottom-sheet';
import type { DayTotals, DiaryEntry } from '@/domain/diary';
import type { Target } from '@/domain/targets';
import { lt } from '@/i18n/lt';
import { DayGoalCards } from './day-goals';
import { Totals } from './day-sums';

type Props = { visible: boolean; onClose: () => void; target: Target | null; totals: DayTotals; entries: DiaryEntry[] };

/**
 * "Detalės": what the compact header cannot say. The big kcal ring with "Liko ..." / "Viršyta ...", the B / R / A bars, the notes about
 * incomplete data and the day's sums with how much is known. Opened by a tap on the kcal tile or any ring.
 */
export function DayDetails({ visible, onClose, target, totals, entries }: Props) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title={lt.dayHeader.detailsTitle}>
      <DayGoalCards target={target} totals={totals} entries={entries} />
      {entries.length > 0 ? <Totals totals={totals} entries={entries} /> : null}
    </BottomSheet>
  );
}
