import type { Request, Route } from '@playwright/test';

/** Made-up targets and AI usage behind the made-up Supabase address (same shapes as the real tables, see the migrations). */
export type TargetRow = { id: string; user_id: string; valid_from: string; kcal: number | null; protein_g: number | null; fat_g: number | null; carbs_g: number | null; water_ml: number | null; reason: string | null };
export type UsageRow = { status: string; cost_usd: number | string | null; month_start: string };

export type AccountBehaviour = {
  targets: TargetRow[];
  usage: UsageRow[];
  /** The next targets requests fail like with no internet. */
  failTargets: boolean;
  /** Every write: "POST" or "PATCH", to show what the app did (insert for a new day, update for the same day). */
  writes: string[];
};
export const accountBehaviour = (over: Partial<AccountBehaviour> = {}): AccountBehaviour => ({
  targets: [{ id: 'cccccccc-0000-4000-8000-000000000001', user_id: 'aaaaaaaa-0000-4000-8000-000000000001', valid_from: '2026-01-01', kcal: 2300, protein_g: 150, fat_g: 75, carbs_g: 250, water_ml: 2000, reason: 'Pradinis tikslas' }],
  usage: [], failTargets: false, writes: [], ...over,
});

export async function handleAccount(route: Route, req: Request, url: URL, state: AccountBehaviour, json: (r: Route, s: number, b: unknown) => Promise<void>): Promise<boolean> {
  if (url.pathname === '/rest/v1/ai_usage') {
    const month = (url.searchParams.get('month_start') ?? '').replace('eq.', '');
    await json(route, 200, state.usage.filter((u) => u.month_start === month).map(({ status, cost_usd }) => ({ status, cost_usd })));
    return true;
  }
  if (url.pathname !== '/rest/v1/targets') return false;
  if (state.failTargets) {
    await route.abort('internetdisconnected');
    return true;
  }
  if (req.method() === 'GET') {
    const lte = (url.searchParams.get('valid_from') ?? '').replace('lte.', '');
    const rows = state.targets.filter((t) => !lte || t.valid_from <= lte).sort((a, b) => b.valid_from.localeCompare(a.valid_from));
    await json(route, 200, rows.slice(0, Number(url.searchParams.get('limit') ?? rows.length)));
    return true;
  }
  if (req.method() === 'POST') {
    state.writes.push('POST');
    const b = req.postDataJSON() as Omit<TargetRow, 'id'>;
    if (state.targets.some((t) => t.valid_from === b.valid_from)) {
      await json(route, 409, { code: '23505', message: 'duplicate key value violates unique constraint "targets_user_id_valid_from_key"', details: null, hint: null });
      return true;
    }
    const row = { id: `cccccccc-0000-4000-8000-${String(state.targets.length + 1).padStart(12, '0')}`, ...b } as TargetRow;
    state.targets.push(row);
    await json(route, 201, [row]);
    return true;
  }
  if (req.method() === 'PATCH') {
    state.writes.push('PATCH');
    const id = (url.searchParams.get('id') ?? '').replace('eq.', '');
    const row = state.targets.find((t) => t.id === id);
    if (row) Object.assign(row, req.postDataJSON());
    await json(route, 200, row ? [row] : []);
    return true;
  }
  return false;
}
