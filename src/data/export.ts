// G7: reads the signed-in person's rows (row level security shows no one else's) and builds the "one file" copy.
// It only READS, and the rows go nowhere but into the file the person downloads: nothing is uploaded or written to a log.
// (Plain TypeScript without enums or constructor shortcuts, so the database test can run this file as it is.)
import { assembleCopy, chunks, countRows, distinctValues, missingTables, serializeCopy, type CopyCounts, type CopyParts, type CopyRow, type CopyTable } from '../domain/json-copy.ts';
import { classifyFailure } from './diary.ts';

export type ExportErrorKind = 'offline' | 'auth' | 'failed';
export class ExportError extends Error {
  kind: ExportErrorKind;
  constructor(kind: ExportErrorKind) {
    super(kind);
    this.name = 'ExportError';
    this.kind = kind;
  }
}

/** The finished copy: the text of the file and the rows per table. Nothing is built unless EVERY table was read in full. */
export type CopyFile = { json: string; counts: CopyCounts; /** tables the database did not have yet: left out of the file (see OPTIONAL_TABLES) */ skipped: CopyTable[] };
/** `done` of `total` read steps (a step is one table, or one batch of ids): the screen shows it while it waits. */
export type ExportProgress = { done: number; total: number };

export type ExportApi = {
  build(onProgress?: (p: ExportProgress) => void): Promise<CopyFile>;
};

type Reply = { data: unknown; error: { message?: string; code?: string } | null; status?: number };
type Query = PromiseLike<Reply> & {
  gt(column: string, value: string): Query;
  in(column: string, values: string[]): Query;
  not(column: string, operator: string, value: unknown): Query;
  order(column: string, options: { ascending: boolean }): Query;
  limit(count: number): Query;
  retry(enabled: boolean): PromiseLike<Reply>;
};
export type ExportClient = { from(table: string): { select(columns: string): Query } };

/** Rows asked for in one request (the server's own limit is 1000). */
const PAGE = 1000;
/** Ids in one `in (...)` request: short enough for the address of the request. */
const ID_BATCH = 100;

/** Tables of the person, read whole, and the column the pages walk along (the key: stable even when a row is added meanwhile). */
const OWN_TABLES = [
  { table: 'log_entries', key: 'id' },
  { table: 'foods', key: 'id' },
  // the shared USDA portions have no owner: they come back from git, not from the copy
  { table: 'portions', key: 'id', ownedOnly: true },
  { table: 'recipes', key: 'id' },
  { table: 'recipe_items', key: 'id' },
  { table: 'targets', key: 'id' },
  { table: 'profiles', key: 'user_id' },
  { table: 'ai_usage', key: 'id' },
  { table: 'measurements', key: 'id' },
] as const;

/**
 * Tables whose migration may be merged (and so the app published) BEFORE the owner has applied it. Missing one of these must never
 * block the copy that is needed just before applying it: the table is skipped and the file has no key for it. ANY other error still stops everything.
 * Empty now: `measurements` was here until its migration was applied (2026-12-24), and a missing table is an error again. When the next
 * migration adds a table, put its name here in the SAME pull request (and see OptionalTable in src/domain/json-copy.ts), and take it out once applied.
 */
export const OPTIONAL_TABLES: readonly string[] = [];

/** "There is no such table": PostgREST PGRST205 (not in the schema cache), Postgres 42P01, or a 404 that says the table / relation is missing. */
export function isMissingTable(error: { message?: string; code?: string } | null, status?: number): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === '42P01') return true;
  return status === 404 && /relation .* does not exist|could not find the table/i.test(error.message ?? '');
}

export function createExportApi(client: ExportClient, optionalTables: readonly string[] = OPTIONAL_TABLES): ExportApi {
  /** `null` = the table does not exist (only asked for tables in OPTIONAL_TABLES; for any other table this is an ordinary error). */
  async function run(q: Query, optional = false): Promise<CopyRow[] | null> {
    let r: Reply;
    try {
      r = await q.retry(false);
    } catch (e) {
      throw new ExportError((typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError ? 'offline' : 'failed');
    }
    if (r.error) {
      if (optional && isMissingTable(r.error, r.status)) return null;
      const kind = classifyFailure(r.error, r.status);
      throw new ExportError(kind === 'conflict' ? 'failed' : kind);
    }
    return Array.isArray(r.data) ? (r.data as CopyRow[]) : [];
  }

  /** The whole table, page by page, until a page comes back empty (the server may cap a page below the size asked for). */
  async function readAll(table: string, key: string, ownedOnly: boolean): Promise<CopyRow[] | null> {
    const optional = optionalTables.includes(table);
    const rows: CopyRow[] = [];
    let last: string | null = null;
    for (;;) {
      let q = client.from(table).select('*');
      if (ownedOnly) q = q.not('user_id', 'is', null);
      if (last !== null) q = q.gt(key, last);
      const page = await run(q.order(key, { ascending: true }).limit(PAGE), optional);
      if (page === null) return null;
      if (page.length === 0) return rows;
      rows.push(...page);
      const next = page[page.length - 1][key];
      if (typeof next !== 'string' || next === last) throw new ExportError('failed'); // a page that does not move on would never end
      last = next;
    }
  }

  async function readByIds(table: string, columns: string, ids: string[]): Promise<CopyRow[]> {
    const rows: CopyRow[] = [];
    for (const batch of chunks(ids, ID_BATCH)) rows.push(...((await run(client.from(table).select(columns).in('id', batch).order('id', { ascending: true }).limit(PAGE))) as CopyRow[]));
    return rows;
  }

  return {
    async build(onProgress) {
      const idBatches = (n: number) => Math.ceil(n / ID_BATCH);
      let done = 0;
      let total = OWN_TABLES.length; // the id steps are added once the ids are known
      const step = () => onProgress?.({ done: ++done, total });
      onProgress?.({ done, total });

      const own = {} as Record<string, CopyRow[]>;
      for (const t of OWN_TABLES) {
        const rows = await readAll(t.table, t.key, 'ownedOnly' in t);
        if (rows !== null) own[t.table] = rows; // null: the table is not in this database yet (optional tables only)
        step();
      }

      // the shared tables: only what the person's rows point at
      const offIds = [...new Set([...distinctValues(own.log_entries, 'off_food_id'), ...distinctValues(own.recipe_items, 'off_food_id')])];
      const refIds = [...new Set([...distinctValues(own.log_entries, 'reference_food_id'), ...distinctValues(own.recipe_items, 'reference_food_id'), ...distinctValues(own.portions, 'reference_food_id')])];
      total += idBatches(offIds.length) + idBatches(refIds.length);
      onProgress?.({ done, total });
      const offFoods = await readByIds('off_foods', '*', offIds);
      done += idBatches(offIds.length);
      onProgress?.({ done, total });
      const referenceMap = await readByIds('reference_foods', 'id, source, source_id', refIds);
      done += idBatches(refIds.length);
      onProgress?.({ done, total });

      const copy = assembleCopy({
        log_entries: own.log_entries,
        foods: own.foods,
        portions: own.portions,
        recipes: own.recipes,
        recipe_items: own.recipe_items,
        targets: own.targets,
        profiles: own.profiles,
        ai_usage: own.ai_usage,
        off_foods: offFoods,
        off_calls: [],
        measurements: own.measurements, // undefined when the table does not exist yet: no key in the file
        reference_food_map: referenceMap,
      } satisfies CopyParts);
      return { json: serializeCopy(copy), counts: countRows(copy), skipped: missingTables(copy) };
    },
  };
}
