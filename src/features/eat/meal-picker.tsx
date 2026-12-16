import { ChipRow } from '@/components/chip-row';
import { MEAL_IDS, type MealId } from '@/domain/meals';
import { lt } from '@/i18n/lt';

const OPTIONS = MEAL_IDS.map((id) => ({ value: id, label: lt.meals[id] }));

export function MealPicker({ value, onChange }: { value: MealId; onChange: (m: MealId) => void }) {
  return <ChipRow options={OPTIONS} value={value} onChange={onChange} label={lt.log.meal} />;
}
