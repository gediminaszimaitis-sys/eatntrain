// The "one file" copy of the person's data (G7): the SAME format as scripts/json-copy-export.sql ("eatntrain-json-copy-1"), so that
// scripts/json-copy-restore.sh puts it back. Pure code: no React, no Supabase.
// (Plain TypeScript without enums or constructor shortcuts, so the database test can run this file as it is.)
import { localDate } from './dates.ts';

export const COPY_FORMAT = 'eatntrain-json-copy-1';

/** The eleven tables of the copy, in the order of scripts/json-copy-export.sql. */
export const COPY_TABLES = ['log_entries', 'foods', 'portions', 'recipes', 'recipe_items', 'targets', 'profiles', 'ai_usage', 'off_foods', 'off_calls', 'measurements'] as const;
export type CopyTable = (typeof COPY_TABLES)[number];
/**
 * Tables that a database may not have yet (a migration still waiting to be applied). When the app reads one and finds no such table,
 * it leaves the key out of the file; scripts/json-copy-restore.sql takes a missing key of these as an empty table. Add a table here
 * (and to OPTIONAL_TABLES in src/data/export.ts) when its migration is merged before it is applied. Remove it again once it is applied everywhere.
 */
export type OptionalTable = 'measurements';

export type CopyRow = Record<string, unknown>;
/** The rows of every table, plus the USDA map (id + source + source_id of the USDA foods the rows point at). */
export type CopyParts = Omit<Record<CopyTable, CopyRow[]>, OptionalTable> & { reference_food_map: CopyRow[]; measurements?: CopyRow[] };
export type CopyCounts = Record<CopyTable, number>;

/**
 * The file's content as one object. Rows stay exactly as the database gave them (column names and values), so a restore
 * brings back every value. `off_calls` is always an empty list: it is the server's rate limit, not the person's data.
 */
export function assembleCopy(parts: CopyParts): Record<string, unknown> {
  return {
    format: COPY_FORMAT,
    log_entries: parts.log_entries,
    foods: parts.foods,
    portions: parts.portions,
    recipes: parts.recipes,
    recipe_items: parts.recipe_items,
    targets: parts.targets,
    profiles: parts.profiles,
    ai_usage: parts.ai_usage,
    off_foods: parts.off_foods,
    off_calls: [],
    // a table the database does not have yet: no key at all (a restore reads a missing key of these as empty)
    ...(parts.measurements ? { measurements: parts.measurements } : {}),
    reference_food_map: parts.reference_food_map,
  };
}

/** Rows per table, to show the person (so the numbers can be compared with docs/KOPIJA-RANKA.md). */
export function countRows(copy: Record<string, unknown>): CopyCounts {
  const out = {} as CopyCounts;
  for (const t of COPY_TABLES) {
    const rows = copy[t];
    out[t] = Array.isArray(rows) ? rows.length : 0;
  }
  return out;
}

/** The tables the file has no key for (the database did not have them yet). */
export const missingTables = (copy: Record<string, unknown>): CopyTable[] => COPY_TABLES.filter((t) => t !== 'off_calls' && !Array.isArray(copy[t]));

export const totalRows = (counts: CopyCounts): number => COPY_TABLES.reduce((sum, t) => sum + counts[t], 0);

/** The text of the file: one line of JSON (it can be large). */
export const serializeCopy = (copy: Record<string, unknown>): string => JSON.stringify(copy);

/** `eatntrain-kopija-2026-12-24.json`: the day is the LOCAL day (Europe/Vilnius), not the UTC day. */
export const copyFileName = (now: Date): string => `eatntrain-kopija-${localDate(now)}.json`;

/** The distinct, not empty values of a column (the ids the rows point at). */
export function distinctValues(rows: readonly CopyRow[], column: string): string[] {
  const seen = new Set<string>();
  for (const r of rows) {
    const v = r[column];
    if (typeof v === 'string' && v !== '') seen.add(v);
  }
  return [...seen];
}

export function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
