/** Lowercase and strip diacritics so "kiausinis" finds "Kiaušinis". */
export function foldText(text: string): string {
  return text
    .toLowerCase()
    .replace(/ą/g, 'a').replace(/č/g, 'c').replace(/ę/g, 'e').replace(/ė/g, 'e')
    .replace(/į/g, 'i').replace(/š/g, 's').replace(/ų/g, 'u').replace(/ū/g, 'u').replace(/ž/g, 'z');
}

export const matchesQuery = (name: string, query: string): boolean =>
  foldText(name).includes(foldText(query.trim()));
