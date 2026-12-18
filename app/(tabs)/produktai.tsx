import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ChipRow } from '@/components/chip-row';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Snackbar, type SnackbarMessage } from '@/components/snackbar';
import { TextField } from '@/components/text-field';
import { matchesQuery } from '@/domain/search';
import { formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { FoodRow } from '@/features/eat/food-row';
import { FOODS } from '@/mock/foods';
import { useFoodsApi } from '@/features/foods/foods-context';
import { LiveFoodsScreen } from '@/features/foods/live-foods-screen';
import { SketchGate } from '@/sketch/sketch-gate';
import { useSketch } from '@/sketch/use-sketch';

type Filter = 'all' | 'own' | 'recipes';
const FILTERS = [
  { value: 'all', label: lt.foods.filterAll },
  { value: 'own', label: lt.foods.filterOwn },
  { value: 'recipes', label: lt.foods.filterRecipes },
] as const;

/** Real products when signed in to the live app; the fictional sketch in the sketch build. */
export default function FoodsScreen() {
  const api = useFoodsApi();
  return api ? <LiveFoodsScreen api={api} /> : <SketchFoodsScreen />;
}

function SketchFoodsScreen() {
  const router = useRouter();
  const sketch = useSketch();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);

  const items =
    sketch.state === 'empty'
      ? []
      : FOODS.filter((f) =>
          filter === 'all' ? true : filter === 'own' ? f.source === 'own' : f.kind === 'recipe',
        ).filter((f) => matchesQuery(f.name, query));

  return (
    <SketchGate title={lt.foods.title} state={sketch.state} onRetry={sketch.clear}>
      <Screen title={lt.foods.title} sampleData overlay={<Snackbar message={snack} onDismiss={() => setSnack(null)} />}>
        <TextField
          label={lt.common.search}
          hideLabel
          value={query}
          onChangeText={setQuery}
          placeholder={lt.foods.searchPlaceholder}
        />
        <ChipRow options={FILTERS} value={filter} onChange={setFilter} label={lt.foods.title} />
        <Button
          label={lt.foods.newFood}
          icon="add"
          variant="secondary"
          onPress={() => setSnack({ text: lt.sketch.notice })}
          fullWidth
        />
        <Card>
          {items.length === 0 ? (
            <ScreenState kind="empty" title={lt.foods.emptyTitle} hint={lt.foods.emptyHint} />
          ) : (
            items.map((f) => (
              <FoodRow
                key={f.id}
                food={f}
                showSource
                subtitle={`${formatKcal(f.per100.kcal)} / ${lt.foods.per100}`}
                onOpen={() => router.push(`/produktas/${f.id}`)}
              />
            ))
          )}
        </Card>
      </Screen>
    </SketchGate>
  );
}
