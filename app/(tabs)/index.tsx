import { useMemo } from 'react';

import { useDiaryApi } from '@/features/diary/diary-context';
import { DayView } from '@/features/diary/day-view';
import { useToday } from '@/features/diary/describe';
import { useAccountApis } from '@/features/profile/account-context';
import { lt } from '@/i18n/lt';
import { createSketchDiary, createSketchMeasurements, createSketchTargets } from '@/mock/sketch-sources';
import { useStore } from '@/mock/store';
import { SketchGate } from '@/sketch/sketch-gate';
import { useSketch } from '@/sketch/use-sketch';

/** The real diary when signed in to the app; the SAME screen with example data in the sketch build. */
export default function DayScreen() {
  const api = useDiaryApi();
  return api ? <LiveDay api={api} /> : <SketchDay />;
}

function LiveDay({ api }: { api: NonNullable<ReturnType<typeof useDiaryApi>> }) {
  const account = useAccountApis();
  // Real today: read every 30 s and when the person comes back to the app.
  const today = useToday();
  return <DayView api={api} today={today} targets={account?.targets ?? null} measurements={account?.measurements ?? null} />;
}

function SketchDay() {
  const sketch = useSketch();
  const today = useStore((s) => s.today);
  // a new source whenever the sketch memory's entries change (logged on Įrašyti, copied, deleted), so the Day reads them again at once
  const entries = useStore((s) => s.entries);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `entries` is the trigger: the source reads the memory at call time
  const diary = useMemo(() => createSketchDiary({ empty: sketch.state === 'empty' }), [entries, sketch.state]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- same trigger: the eaten kcal change the over-the-goal scenario's goal
  const targets = useMemo(() => createSketchTargets(sketch.scenario), [entries, sketch.scenario]);
  const measurements = useMemo(() => createSketchMeasurements(), []);
  return (
    <SketchGate title={lt.day.title} state={sketch.state} onRetry={sketch.clear}>
      <DayView api={diary} today={today} targets={targets} measurements={measurements} />
    </SketchGate>
  );
}
