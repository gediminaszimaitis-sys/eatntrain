import type { Request, Route } from '@playwright/test';

/** Made-up rows behind the made-up Supabase address for "Atsisiųsti visus duomenis": the full reads of the person's tables (select=*) and of the shared ones by id. */
type Row = Record<string, unknown>;
export type ExportBehaviour = {
  tables: Record<string, Row[]>;
  /** Requests for this table fail like with no internet (set to null to let them through). */
  failTable: string | null;
  /** Tables the made-up database does not have (404 PGRST205, like PostgREST before a migration is applied). */
  missingTables: string[];
  /** Milliseconds every answer is held back (to see the progress, or to tap twice). */
  delayMs: number;
  /** Rows per page the made-up server gives, whatever limit is asked for (like the real server's own limit). */
  pageCap: number;
  /** Every export read: the table name. */
  requests: string[];
};
export const exportBehaviour = (over: Partial<ExportBehaviour> = {}): ExportBehaviour => ({ tables: {}, failTable: null, missingTables: [], delayMs: 0, pageCap: 1000, requests: [], ...over });

const NAMES = new Set(['log_entries', 'foods', 'portions', 'recipes', 'recipe_items', 'targets', 'profiles', 'ai_usage', 'measurements', 'off_foods', 'reference_foods']);

/** True when the request was an export read (and it was answered). Other reads of the same tables (the screens' own) are left to the other made-up servers. */
export async function handleExport(route: Route, req: Request, url: URL, state: ExportBehaviour, json: (r: Route, s: number, b: unknown) => Promise<void>): Promise<boolean> {
  const table = url.pathname.replace('/rest/v1/', '');
  const select = url.searchParams.get('select');
  const isExport = req.method() === 'GET' && NAMES.has(table) && (select === '*' || (table === 'reference_foods' && select === 'id,source,source_id'));
  if (!isExport || url.searchParams.get('limit') !== '1000') return false;
  state.requests.push(table);
  if (state.delayMs > 0) await new Promise((r) => setTimeout(r, state.delayMs));
  if (state.missingTables.includes(table)) {
    await json(route, 404, { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache`, details: null, hint: null });
    return true;
  }
  if (state.failTable === table) {
    await route.abort('internetdisconnected');
    return true;
  }
  let rows = [...(state.tables[table] ?? [])];
  const order = (url.searchParams.get('order') ?? '').replace('.asc', '');
  const gt = url.searchParams.get(order);
  if (gt?.startsWith('gt.')) rows = rows.filter((r) => String(r[order]) > gt.slice(3));
  if (url.searchParams.get('user_id') === 'not.is.null') rows = rows.filter((r) => r.user_id !== null);
  const ids = url.searchParams.get('id');
  if (ids?.startsWith('in.(')) {
    const wanted = ids.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, ''));
    rows = rows.filter((r) => wanted.includes(String(r.id)));
  }
  rows.sort((a, b) => (String(a[order]) < String(b[order]) ? -1 : 1));
  const cols = select === '*' ? null : (select ?? '').split(',');
  await json(route, 200, rows.slice(0, state.pageCap).map((r) => (cols ? Object.fromEntries(cols.map((c) => [c, r[c]])) : r)));
  return true;
}
