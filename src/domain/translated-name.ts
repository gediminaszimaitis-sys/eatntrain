// The name of a product from Open Food Facts as the person sees it: the automatic Lithuanian translation when there is a real one,
// otherwise the name as it is. Plain TypeScript, no React, no Supabase.

export type DisplayName = {
  /** What is shown as the product's name. */
  title: string;
  /** The name as Open Food Facts has it, only when `title` is a translation; otherwise null. */
  original: string | null;
};

/** A field that may be missing, null, blank or of a wrong type (old rows, old fake data): only a non-blank string is kept. */
export function cleanTranslation(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/**
 * Translated only when `nameLtAuto` is not blank AND differs from `name` (after trimming, ignoring upper/lower case).
 * A "translation" equal to the name (a brand, a name already in Lithuanian) is NOT shown as translated.
 */
export function displayName(name: string, nameLtAuto: unknown): DisplayName {
  const lt = cleanTranslation(nameLtAuto);
  const original = name.trim();
  if (lt === null || lt.toLocaleLowerCase('lt') === original.toLocaleLowerCase('lt')) return { title: name, original: null };
  return { title: lt, original: name };
}
