import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import type { FoodsApi } from '@/data/foods';
import { partsFromLines, type PartProblem, type RecipePart } from '@/domain/dish-recipe';
import type { Line } from '@/domain/photo';
import type { ReferenceFood } from '@/domain/reference-food';
import { lt } from '@/i18n/lt';
import { DishRecipeForm } from '@/features/recipes/dish-recipe-form';
import { useRecipesApi } from '@/features/recipes/recipes-context';
import { SPACING } from '@/theme/layout';
import { ProductSearch } from './product-search';

type Props = {
  name: string;
  /** The parts of the dish (the lines that will be logged). */
  lines: Line[];
  foods: FoodsApi;
  /** The person chose a product for a part that had none. */
  onChoose: (lineKey: string, food: ReferenceFood) => void;
  /** Text review only: the label photo for a part that has only the AI's estimate. */
  onLabel?: (lineKey: string) => void;
};

/** "Išsaugoti kaip receptą" on the dish card of a review screen (nothing when there is no database). */
export function DishRecipe({ name, lines, foods, onChoose, onLabel }: Props) {
  const recipes = useRecipesApi();
  const [open, setOpen] = useState(false);
  if (!recipes) return null;
  if (!open) return <Button label={lt.dish.recipeButton} accessibilityLabel={lt.dish.recipeButtonAria(name)} variant="secondary" icon="book-outline" onPress={() => setOpen(true)} fullWidth />;
  const byKey = new Map(lines.map((l) => [l.key, l]));
  return (
    <DishRecipeForm
      api={recipes}
      dishName={name}
      parts={partsFromLines(lines)}
      onClose={() => setOpen(false)}
      renderFix={(part, problem) => <PartFix part={part} problem={problem} foods={foods} onChoose={onChoose} onLabel={onLabel && byKey.get(part.key)?.match === 'none' ? onLabel : undefined} />}
    />
  );
}

function PartFix({ part, problem, foods, onChoose, onLabel }: { part: RecipePart; problem: Exclude<PartProblem, 'ok'>; foods: FoodsApi; onChoose: Props['onChoose']; onLabel?: (key: string) => void }) {
  const [searching, setSearching] = useState(false);
  if (problem !== 'no_product') return null;
  return (
    <View style={styles.gap}>
      {searching ? (
        <ProductSearch
          foods={foods}
          title={lt.photo.changeFood}
          onClose={() => setSearching(false)}
          onPick={(f) => {
            onChoose(part.key, f);
            setSearching(false);
          }}
        />
      ) : (
        <Button label={lt.dish.recipePickProduct} accessibilityLabel={lt.dish.recipePickProductAria(part.name)} variant="secondary" onPress={() => setSearching(true)} />
      )}
      {onLabel ? <Button label={lt.text.labelButton} icon="camera-outline" variant="secondary" onPress={() => onLabel(part.key)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ gap: { gap: SPACING.xs, paddingVertical: SPACING.xs } });
