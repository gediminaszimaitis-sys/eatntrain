import { draftFromLabel, type Draft, type FoodForm, type LabelResult, type LabelVariant, type ValueField } from '@/domain/own-food';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import type { FormStart } from './own-food-form';

/** Sentences saying which label column was taken and what was converted (all of it shown next to the numbers). */
export function provenanceNotes(d: Draft): { notes: string[]; converted: ValueField[] } {
  const p = d.provenance;
  const o = lt.own;
  const n = (v: number, dec = 1) => formatNumber(v, dec);
  const notes: string[] = [];
  const converted: ValueField[] = [];
  if (p.column === 'per_100g') notes.push(o.column100g);
  else if (p.column === 'per_100ml') notes.push(o.column100ml(n(p.gramsPer100ml ?? 0)));
  else if (p.portionMl !== null) notes.push(o.columnPortionMl(n(p.portionMl), n(p.portionG ?? 0), n(p.gramsPer100ml ?? 0)));
  else notes.push(o.columnPortion(n(p.portionG ?? 0)));
  if (p.kcalFromKj !== null) {
    notes.push(o.fromKj(n(p.kcalFromKj, 0), d.text.kcal));
    converted.push('kcal');
  }
  if (p.saltFromSodium !== null) {
    notes.push(o.fromSodium(n(p.saltFromSodium, 0), d.text.salt));
    converted.push('salt');
  }
  if (p.column !== 'per_100g') converted.push('kcal', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'satFat', 'salt');
  return { notes, converted: [...new Set(converted)] };
}

export type FormDraft = { saveId: string; start: FormStart; notes: string[]; upper: ValueField[]; converted: ValueField[] };

const SUFFIX = { dry: lt.own.suffixDry, prepared: lt.own.suffixPrepared } as const;

/** One label variant -> a form to show, or what is still missing (the weight of 100 ml). */
export function toFormDraft(variant: LabelVariant, label: LabelResult, gramsPer100ml: number | null, saveId: string):
  | { status: 'ok'; draft: FormDraft }
  | { status: 'needs-density' }
  | { status: 'none' } {
  const r = draftFromLabel(variant, label, { gramsPer100ml });
  if (r.status === 'needs-density') return { status: 'needs-density' };
  if (r.status === 'none') return { status: 'none' };
  const form: FoodForm | null = variant.form === 'as_sold' ? null : variant.form;
  const base = (r.draft.name ?? '').trim();
  const name = base && form ? `${base} (${SUFFIX[form]})` : base;
  const { notes, converted } = provenanceNotes(r.draft);
  return {
    status: 'ok',
    draft: { saveId, start: { name, brand: r.draft.brand ?? '', text: r.draft.text, origin: 'label', form, tick: false }, notes, upper: r.draft.provenance.upper, converted },
  };
}
