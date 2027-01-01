import type { Request, Route } from '@playwright/test';

/** Made-up targets and AI usage behind the made-up Supabase address (same shapes as the real tables, see the migrations). */
export type TargetRow = { id: string; user_id: string; valid_from: string; kcal: number | null; protein_g: number | null; fat_g: number | null; carbs_g: number | null; water_ml: number | null; reason: string | null; source?: string | null; inputs?: Record<string, unknown> | null };
export type ProfileRow = Record<string, unknown>;
export type MeasurementRow = { id: string; kind: string; amount: number; local_date: string; measured_at: string; client_id: string; deleted_at: string | null; source?: string };
export type HealthKeyRow = { id: string; key_id: string; key_hash: string; label: string | null; created_at: string; last_used_at: string | null; revoked_at: string | null };
export type UsageRow = { status: string; cost_usd: number | string | null; month_start: string; kind?: string };

export type AccountBehaviour = {
  targets: TargetRow[];
  usage: UsageRow[];
  /** The next targets requests fail like with no internet. */
  failTargets: boolean;
  /** Every write: "POST" or "PATCH", to show what the app did (insert for a new day, update for the same day). */
  writes: string[];
  /** The person's profile (zero or one row) and weight/water records, for the goal calculator. */
  profiles: ProfileRow[];
  measurements: MeasurementRow[];
  /** The next writes of this step fail with a server error (set to null to let them through). Counts how many failed. */
  failStep: 'profile' | 'weight' | 'targets' | null;
  failed: number;
  /** Every goal calculator write in order: 'profile', 'weight', 'targets'. */
  goalWrites: string[];
  /** The water/weight pages' own requests (the list, log_measurement, the delete) fail like with no internet while this is 'offline'. */
  failMeasurements: 'offline' | null;
  /** Every request of those pages in order: 'list', 'log', 'delete' or 'restore'. */
  measurementCalls: string[];
  /** The Apple Health import keys (the table the person may read, except key_hash which the fake never sends) and every request that touched them. */
  healthKeys: HealthKeyRow[];
  healthKeyCalls: string[];
  /** The `select` of every list request: it must never name key_hash. */
  healthKeySelects: string[];
  /** The next create_health_key calls (this many) fail like with no internet. */
  failKeyCreate: number;
  /** Answers key_id_taken once to the first create_health_key. */
  keyIdTakenOnce: boolean;
  /** The next targets POST is stored, but its answer never arrives (the connection drops on the way back), once. */
  loseNextTargetReply: boolean;
};
export const accountBehaviour = (over: Partial<AccountBehaviour> = {}): AccountBehaviour => ({
  targets: [{ id: 'cccccccc-0000-4000-8000-000000000001', user_id: 'aaaaaaaa-0000-4000-8000-000000000001', valid_from: '2026-01-01', kcal: 2300, protein_g: 150, fat_g: 75, carbs_g: 250, water_ml: 2000, reason: 'Pradinis tikslas' }],
  usage: [], failTargets: false, writes: [], profiles: [], measurements: [], failStep: null, failed: 0, goalWrites: [], failMeasurements: null, measurementCalls: [], healthKeys: [], healthKeyCalls: [], healthKeySelects: [], failKeyCreate: 0, keyIdTakenOnce: false, loseNextTargetReply: false, ...over,
});

export async function handleAccount(route: Route, req: Request, url: URL, state: AccountBehaviour, json: (r: Route, s: number, b: unknown) => Promise<void>): Promise<boolean> {
  if (url.pathname === '/rest/v1/ai_usage') {
    const month = (url.searchParams.get('month_start') ?? '').replace('eq.', '');
    await json(route, 200, state.usage.filter((u) => u.month_start === month).map(({ status, cost_usd, kind }) => (kind ? { status, cost_usd, kind } : { status, cost_usd })));
    return true;
  }
  if (url.pathname === '/rest/v1/profiles') {
    if (req.method() === 'GET') {
      await json(route, 200, state.profiles.slice(0, Number(url.searchParams.get('limit') ?? state.profiles.length)));
      return true;
    }
    state.goalWrites.push('profile');
    if (state.failStep === 'profile') {
      state.failed += 1;
      await json(route, 500, { code: '500', message: 'boom', details: null, hint: null });
      return true;
    }
    if (req.method() === 'POST') {
      state.profiles.push(req.postDataJSON() as ProfileRow);
      await json(route, 201, [{ user_id: (req.postDataJSON() as ProfileRow).user_id }]);
      return true;
    }
    if (req.method() === 'PATCH') {
      if (state.profiles[0]) Object.assign(state.profiles[0], req.postDataJSON());
      await json(route, 200, state.profiles[0] ? [{ user_id: state.profiles[0].user_id }] : []);
      return true;
    }
    return false;
  }
  if (url.pathname === '/rest/v1/health_import_keys' && req.method() === 'GET') {
    state.healthKeyCalls.push('list');
    state.healthKeySelects.push(url.searchParams.get('select') ?? '');
    const rows = state.healthKeys.filter((k) => k.revoked_at === null);
    await json(route, 200, rows.map(({ key_hash: _hash, ...k }) => k));
    return true;
  }
  if (url.pathname === '/rest/v1/rpc/create_health_key' && req.method() === 'POST') {
    const b = req.postDataJSON() as { p_key_id: string; p_key_hash: string; p_label: string | null };
    state.healthKeyCalls.push('create');
    if (state.failKeyCreate > 0) {
      state.failKeyCreate -= 1;
      await route.abort('internetdisconnected');
      return true;
    }
    if (state.keyIdTakenOnce) {
      state.keyIdTakenOnce = false;
      await json(route, 409, { code: 'PT409', message: 'key_id_taken', details: null, hint: null });
      return true;
    }
    let row = state.healthKeys.find((k) => k.key_id === b.p_key_id);
    if (row && row.key_hash !== b.p_key_hash) {
      await json(route, 409, { code: 'PT409', message: 'key_id_taken', details: null, hint: null });
      return true;
    }
    if (!row) {
      for (const k of state.healthKeys) if (k.revoked_at === null) k.revoked_at = new Date().toISOString();
      row = { id: `99999999-0000-4000-8000-${String(state.healthKeys.length + 1).padStart(12, '0')}`, key_id: b.p_key_id, key_hash: b.p_key_hash, label: b.p_label, created_at: new Date().toISOString(), last_used_at: null, revoked_at: null };
      state.healthKeys.push(row);
    }
    await json(route, 200, { id: row.id, key_id: row.key_id, label: row.label, created_at: row.created_at, revoked_at: row.revoked_at });
    return true;
  }
  if (url.pathname === '/rest/v1/rpc/revoke_health_key' && req.method() === 'POST') {
    const b = req.postDataJSON() as { p_id: string };
    state.healthKeyCalls.push('revoke');
    const row = state.healthKeys.find((k) => k.id === b.p_id);
    if (row && row.revoked_at === null) row.revoked_at = new Date().toISOString();
    await json(route, 200, null);
    return true;
  }
  if (url.pathname === '/rest/v1/measurements' && req.method() === 'GET' && (url.searchParams.get('select') ?? '').includes('client_id')) {
    // the water / weight pages' list: one kind, the days asked, not deleted, paged along the id
    state.measurementCalls.push('list');
    if (state.failMeasurements === 'offline') {
      await route.abort('internetdisconnected');
      return true;
    }
    const kind = (url.searchParams.get('kind') ?? '').replace('eq.', '');
    const days = url.searchParams.getAll('local_date');
    const from = days.find((d) => d.startsWith('gte.'))?.slice(4) ?? '0000-00-00';
    const to = days.find((d) => d.startsWith('lte.'))?.slice(4) ?? '9999-99-99';
    const after = (url.searchParams.get('id') ?? '').replace('gt.', '');
    const rows = state.measurements
      .filter((m) => m.kind === kind && m.deleted_at === null && m.local_date >= from && m.local_date <= to && (!after || m.id > after))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .slice(0, Number(url.searchParams.get('limit') ?? 1000));
    await json(route, 200, rows.map(({ deleted_at: _deleted, ...m }) => m));
    return true;
  }
  if (url.pathname === '/rest/v1/measurements' && req.method() === 'GET') {
    const rows = state.measurements.filter((m) => m.kind === 'weight' && m.deleted_at === null).sort((a, b) => b.measured_at.localeCompare(a.measured_at));
    await json(route, 200, rows.slice(0, Number(url.searchParams.get('limit') ?? rows.length)).map((m) => ({ amount: m.amount, local_date: m.local_date })));
    return true;
  }
  if (url.pathname === '/rest/v1/measurements' && req.method() === 'PATCH') {
    const body = req.postDataJSON() as { deleted_at: string | null };
    state.measurementCalls.push(body.deleted_at === null ? 'restore' : 'delete');
    if (state.failMeasurements === 'offline') {
      await route.abort('internetdisconnected');
      return true;
    }
    const id = (url.searchParams.get('id') ?? '').replace('eq.', '');
    const row = state.measurements.find((m) => m.id === id);
    if (row) row.deleted_at = body.deleted_at;
    await json(route, 200, row ? [{ id: row.id }] : []);
    return true;
  }
  if (url.pathname === '/rest/v1/rpc/log_measurement' && req.method() === 'POST') {
    const b = req.postDataJSON() as { p_client_id: string; p_kind: string; p_amount: number; p_local_date: string };
    if (b.p_kind === 'weight') state.goalWrites.push('weight'); // the goal calculator's own list of writes
    state.measurementCalls.push('log');
    if (state.failMeasurements === 'offline') {
      await route.abort('internetdisconnected');
      return true;
    }
    if (state.failStep === 'weight') {
      state.failed += 1;
      await json(route, 500, { code: '500', message: 'boom', details: null, hint: null });
      return true;
    }
    let row = state.measurements.find((m) => m.client_id === b.p_client_id);
    if (!row) {
      row = { id: `eeeeeeee-0000-4000-8000-${String(state.measurements.length + 1).padStart(12, '0')}`, kind: b.p_kind, amount: b.p_amount, local_date: b.p_local_date, measured_at: new Date().toISOString(), client_id: b.p_client_id, deleted_at: null };
      state.measurements.push(row);
    }
    await json(route, 200, row);
    return true;
  }
  if (url.pathname !== '/rest/v1/targets') return false;
  if (state.failStep === 'targets' && req.method() !== 'GET') {
    state.goalWrites.push('targets');
    state.failed += 1;
    await json(route, 500, { code: '500', message: 'boom', details: null, hint: null });
    return true;
  }
  if (req.method() !== 'GET') state.goalWrites.push('targets');
  if (state.failTargets) {
    await route.abort('internetdisconnected');
    return true;
  }
  if (req.method() === 'GET') {
    // every valid_from filter of the request (lte./lt./gte./gt.; the weekly review asks for a range with two of them)
    const filters = url.searchParams.getAll('valid_from').map((f) => ({ op: f.slice(0, f.indexOf('.')), v: f.slice(f.indexOf('.') + 1) }));
    const ok = (day: string) => filters.every(({ op, v }) => (op === 'lte' ? day <= v : op === 'lt' ? day < v : op === 'gte' ? day >= v : op === 'gt' ? day > v : true));
    const asc = (url.searchParams.get('order') ?? '').endsWith('.asc');
    const rows = state.targets.filter((t) => ok(t.valid_from)).sort((a, b) => (asc ? 1 : -1) * a.valid_from.localeCompare(b.valid_from));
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
    if (state.loseNextTargetReply) {
      state.loseNextTargetReply = false;
      await route.abort('internetdisconnected');
      return true;
    }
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
