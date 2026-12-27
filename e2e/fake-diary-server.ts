import type { Route, Request } from '@playwright/test';

import { FAKE_FOODS } from './fake-foods';
import { handleRecipes, recipesState, type RecipesState } from './fake-recipes-server';

/**
 * A made-up diary behind the made-up Supabase address: it answers log_meal (same client_id = same row, other content =
 * 409), the day list and sums, corrections, deleting, and the recent / frequent foods. `rows` shows what is "in the database".
 */
type Row = Record<string, unknown> & { id: string; client_id: string; local_date: string; meal: string; grams: number | null; reference_food_id: string | null; deleted_at: string | null };
type Item = { client_id: string; reference_food_id?: string; food_id?: string; off_food_id?: string; name?: string; kcal_per100?: number | null; protein_g_per100?: number | null; fat_g_per100?: number | null; carbs_g_per100?: number | null; ai_grams_estimate?: number; eaten_fraction?: number; confidence?: string; grams?: number; ml?: number; portion_id?: string; portion_count?: number; dish_id?: string; dish_name?: string };

export const FAKE_PORTIONS = [
  { id: 'aaaaaaaa-0000-4000-8000-0000000000a0', reference_food_id: FAKE_FOODS[0].id as string, label: 'kiaušinis, S dydis', grams: '44.0' },
  { id: 'aaaaaaaa-0000-4000-8000-0000000000a1', reference_food_id: FAKE_FOODS[0].id as string, label: 'kiaušinis, M dydis', grams: '50.0' },
  { id: 'aaaaaaaa-0000-4000-8000-0000000000a2', reference_food_id: FAKE_FOODS[0].id as string, label: 'kiaušinis, L dydis', grams: '56.0' },
  // shrimps: several portions and none of them is "the usual one": nothing is chosen beforehand
  { id: 'aaaaaaaa-0000-4000-8000-0000000000b1', reference_food_id: FAKE_FOODS[3].id as string, label: 'puodelis', grams: '145.0' },
  { id: 'aaaaaaaa-0000-4000-8000-0000000000b2', reference_food_id: FAKE_FOODS[3].id as string, label: 'porcija', grams: '85.0' },
  // bread: the first one listed is not the usual one
  { id: 'aaaaaaaa-0000-4000-8000-0000000000c1', reference_food_id: FAKE_FOODS[4].id as string, label: 'kepaliukas', grams: '500.0' },
  { id: 'aaaaaaaa-0000-4000-8000-0000000000c2', reference_food_id: FAKE_FOODS[4].id as string, label: 'duonos riekė', grams: '32.0' },
];

export type DiaryBehaviour = {
  rows: Row[];
  /** 'down': the diary requests fail like with no internet, once. */
  failNextLog: boolean;
  /** log_meal is written, but the answer never arrives (the connection drops on the way back), once. */
  loseNextReply: boolean;
  /** Every PATCH of log_entries: its query string, to show how many requests an undo made. */
  patches: string[];
  logCalls: number;
  /** What every log_meal call received (the whole body), for the tests. */
  logBodies: Record<string, unknown>[];
  /** What every copy_entries call received (the whole body), for the tests. */
  copyBodies: Record<string, unknown>[];
  /** The person's own products (the foods table), shared with the foods endpoint below. */
  foods: Record<string, unknown>[];
  /** Every write to the foods table: method and body. */
  foodWrites: { method: string; body: Record<string, unknown> }[];
  /** Stored Open Food Facts products (the off_foods table): the server function "barcode-lookup" puts them here. */
  offFoods: Record<string, unknown>[];
  /** The `select` of every RANGE read of log_entries (the weekly recalculation): it must never be `*`. */
  rangeSelects: string[];
} & RecipesState;
export const diaryBehaviour = (): DiaryBehaviour => ({ ...recipesState(), rangeSelects: [], rows: [], failNextLog: false, loseNextReply: false, patches: [], logCalls: 0, logBodies: [], copyBodies: [], foods: [], foodWrites: [], offFoods: [] });

const food = (id: string) => FAKE_FOODS.find((f) => f.id === id)!;
const pick = (state: DiaryBehaviour, item: { food_id?: string; off_food_id?: string; reference_food_id?: string | null }) => (item.off_food_id ? state.offFoods.find((f) => f.id === item.off_food_id) : item.food_id ? state.foods.find((f) => f.id === item.food_id) : item.reference_food_id ? food(item.reference_food_id) : undefined);
const per = (v: unknown, grams: number) => (v === null || v === undefined ? null : String((Number(v) * grams) / 100));

export async function handleDiary(route: Route, req: Request, url: URL, state: DiaryBehaviour, json: (r: Route, s: number, b: unknown) => Promise<void>): Promise<boolean> {
  const path = url.pathname;
  const live = () => state.rows.filter((r) => r.deleted_at === null);
  const body = () => (req.postDataJSON() ?? {}) as Record<string, unknown>;

  if (await handleRecipes(route, req, url, state, json)) return true;

  if (path === '/rest/v1/rpc/log_meal' && req.method() === 'POST') {
    state.logCalls += 1;
    state.logBodies.push(body());
    if (state.failNextLog) {
      state.failNextLog = false;
      await route.abort('internetdisconnected');
      return true;
    }
    const b = body() as { p_batch_id: string; p_local_date: string; p_meal: string; p_method?: string; p_ai_model?: string; p_items: Item[] };
    const out: Row[] = [];
    for (const item of b.p_items) {
      const named = !item.reference_food_id && !item.food_id && !item.off_food_id;
      const f = named ? ({ name: item.name, kcal_per100: item.kcal_per100 ?? null, protein_g_per100: item.protein_g_per100 ?? null, fat_g_per100: item.fat_g_per100 ?? null, carbs_g_per100: item.carbs_g_per100 ?? null } as Record<string, unknown>) : pick(state, item)!;
      const portion = item.portion_id ? FAKE_PORTIONS.find((p) => p.id === item.portion_id) : undefined;
      // the unit: a drink (values per 100 ml) takes ml only, food takes grams only; anything else is refused like the database does (unit_mismatch)
      const basis = named ? (item.ml !== undefined ? 'ml' : 'g') : ((f.basis as string | undefined) ?? 'g');
      if (!named && ((basis === 'ml' && item.ml === undefined) || (basis === 'g' && (item.ml !== undefined || item.grams === undefined) && !portion))) {
        return json(route, 400, { code: 'PT400', message: 'unit_mismatch', details: null, hint: null }).then(() => true);
      }
      const grams = basis === 'ml' ? null : portion ? Math.round(Number(portion.grams) * (item.portion_count ?? 1) * 10) / 10 : (item.grams as number);
      const ml = basis === 'ml' ? (item.ml as number) : null;
      const amount = (basis === 'ml' ? ml : grams) as number;
      const old = state.rows.find((r) => r.client_id === item.client_id);
      if (old) {
        const same = old.local_date === b.p_local_date && old.meal === b.p_meal && old.grams === grams && (old.ml ?? null) === ml && old.reference_food_id === (item.reference_food_id ?? null) && (old.food_id ?? null) === (item.food_id ?? null) && (old.off_food_id ?? null) === (item.off_food_id ?? null);
        if (!same) return json(route, 409, { code: 'PT409', message: 'client_id_conflict', details: JSON.stringify(old), hint: null }).then(() => true);
        out.push(old);
        continue;
      }
      const row: Row = {
        id: `bbbbbbbb-0000-4000-8000-${String(state.rows.length + 1).padStart(12, '0')}`, client_id: item.client_id, batch_id: b.p_batch_id, local_date: b.p_local_date,
        meal: b.p_meal, name: f.name as string, reference_food_id: item.reference_food_id ?? null, food_id: item.food_id ?? null, off_food_id: item.off_food_id ?? null,
        // like the server: an own product that is not checked against its label is never "verified"
        confidence: named ? 'unclear' : item.off_food_id ? 'estimated' : item.food_id ? (f.verification === 'verified' ? (item.confidence ?? 'estimated') : item.confidence === 'unclear' ? 'unclear' : 'estimated') : (item.confidence ?? 'estimated'), note: null, basis, grams, ml,
        method: b.p_method ?? 'manual', ai_model: b.p_ai_model ?? null, ai_grams_estimate: item.ai_grams_estimate ?? null, ai_eaten_fraction: item.eaten_fraction ?? null,
        portion_label: portion?.label ?? null, portion_count: portion ? (item.portion_count ?? 1) : null,
        kcal: per(f.kcal_per100, amount), protein_g: per(f.protein_g_per100, amount), fat_g: per(f.fat_g_per100, amount), carbs_g: per(f.carbs_g_per100, amount),
        fiber_g: per(f.fiber_g_per100, amount), sugar_g: per(f.sugar_g_per100, amount), sat_fat_g: per(f.sat_fat_g_per100, amount), salt_g: per(f.salt_g_per100, amount),
        dish_id: item.dish_id ?? null, dish_name: item.dish_name ?? null, deleted_at: null,
      };
      state.rows.push(row);
      out.push(row);
    }
    if (state.loseNextReply) {
      state.loseNextReply = false;
      await route.abort('internetdisconnected');
      return true;
    }
    await json(route, 200, out);
    return true;
  }

  // R7: copy_preview says which entries exist; copy_entries copies them all or none (the same batch again gives the same copies)
  if (path === '/rest/v1/rpc/copy_preview') {
    const { p_source_ids } = body() as { p_source_ids: string[] };
    await json(route, 200, p_source_ids.map((id) => ({ source_id: id, can_copy: live().some((r) => r.id === id), link_cut: false })));
    return true;
  }
  if (path === '/rest/v1/rpc/copy_entries') {
    state.copyBodies.push(body());
    const b = body() as { p_batch_id: string; p_source_ids: string[]; p_local_date: string; p_meal: string | null };
    const cid = (id: string) => `${b.p_batch_id}:${id}`;
    const already = b.p_source_ids.map((id) => state.rows.find((r) => r.client_id === cid(id)));
    if (already.every(Boolean)) {
      await json(route, 200, already);
      return true;
    }
    const sources = b.p_source_ids.map((id) => live().find((r) => r.id === id));
    if (sources.some((r) => !r)) {
      await json(route, 404, { code: 'PT404', message: 'source_not_found', details: null, hint: null });
      return true;
    }
    const copies = (sources as Row[]).map((src) => ({
      ...src, id: `cccccccc-0000-4000-8000-${String(state.rows.length + 1 + (sources as Row[]).indexOf(src)).padStart(12, '0')}`, client_id: cid(src.id), batch_id: b.p_batch_id,
      local_date: b.p_local_date, meal: b.p_meal ?? src.meal, method: 'copy', eaten_at: null, deleted_at: null,
    })) as Row[];
    state.rows.push(...copies);
    await json(route, 200, copies);
    return true;
  }

  if (path === '/rest/v1/rpc/day_totals') {
    const { p_date } = body() as { p_date: string };
    const rows = live().filter((r) => r.local_date === p_date);
    const sum = (k: string) => {
      const known = rows.filter((r) => r[k] !== null);
      return [known.length === 0 ? null : String(known.reduce((a, r) => a + Number(r[k]), 0)), known.length] as const;
    };
    const [kcal, kcalK] = sum('kcal'); const [p, pK] = sum('protein_g'); const [f, fK] = sum('fat_g'); const [c, cK] = sum('carbs_g');
    const [fi, fiK] = sum('fiber_g'); const [su, suK] = sum('sugar_g'); const [sa, saK] = sum('sat_fat_g'); const [sl, slK] = sum('salt_g');
    await json(route, 200, [{
      entries: rows.length, kcal, kcal_known: kcalK, protein_g: p, protein_g_known: pK, fat_g: f, fat_g_known: fK, carbs_g: c, carbs_g_known: cK,
      fiber_g: fi, fiber_g_known: fiK, sugar_g: su, sugar_g_known: suK, sat_fat_g: sa, sat_fat_g_known: saK, salt_g: sl, salt_g_known: slK,
    }]);
    return true;
  }

  if (path === '/rest/v1/rpc/recent_foods' || path === '/rest/v1/rpc/frequent_foods') {
    const seen = new Map<string, Row[]>();
    const kindOf = (r: Row) => (r.recipe_id ? 'recipe' : r.food_id ? 'own' : r.off_food_id ? 'off' : 'reference');
    for (const r of live().filter((x) => x.recipe_id || x.reference_food_id || x.food_id || x.off_food_id)) {
      const key = `${kindOf(r)}|${(r.recipe_id ?? r.food_id ?? r.off_food_id ?? r.reference_food_id) as string}`;
      seen.set(key, [...(seen.get(key) ?? []), r]);
    }
    const list = [...seen.entries()].map(([key, rs]) => {
      const last = rs[rs.length - 1];
      const [kind, id] = key.split('|');
      const nowBasis = (pick(state, { food_id: kind === 'own' ? id : undefined, off_food_id: kind === 'off' ? id : undefined, reference_food_id: kind === 'reference' ? id : undefined })?.basis as string | undefined) ?? 'g';
      return {
        kind, product_id: id, name: last.name, last_grams: last.grams === null ? null : String(last.grams), last_ml: last.ml === null || last.ml === undefined ? null : String(last.ml),
        last_basis: (last.basis as string | undefined) ?? 'g', product_basis: nowBasis, last_portion_label: last.portion_label, last_portion_count: last.portion_count,
        last_meal: last.meal, last_local_date: last.local_date, last_logged_at: '2026-12-16T10:00:00Z', times_logged: rs.length,
      };
    });
    await json(route, 200, list);
    return true;
  }

  if (path === '/rest/v1/off_foods') {
    const id = url.searchParams.get('id')?.replace('eq.', '');
    await json(route, 200, state.offFoods.filter((r) => !id || r.id === id));
    return true;
  }

  if (path === '/rest/v1/foods') {
    // like the real database: ilike ignores case only, it does NOT treat "s" and "š" alike
    const fold = (t: string) => t.toLowerCase();
    if (req.method() === 'GET') {
      const id = url.searchParams.get('id')?.replace('eq.', '');
      const like = url.searchParams.get('name')?.replace('ilike.', '').replace(/\*/g, '').replace(/%/g, '');
      const onlyLive = url.searchParams.get('deleted_at') === 'is.null';
      const barcode = url.searchParams.get('barcode')?.replace('eq.', '');
      let rows = state.foods.filter((r) => (!id || r.id === id) && (!barcode || r.barcode === barcode) && (!onlyLive || r.deleted_at === null) && (!like || fold(String(r.name)).includes(fold(like))));
      rows = [...rows].sort((a, b) => String(a.name).localeCompare(String(b.name), 'lt'));
      await json(route, 200, rows);
      return true;
    }
    if (req.method() === 'POST') {
      const b = body();
      state.foodWrites.push({ method: 'POST', body: b });
      if (state.foods.some((r) => r.id === b.id)) {
        await json(route, 409, { code: '23505', message: 'duplicate key value violates unique constraint "foods_pkey"', details: null, hint: null });
        return true;
      }
      // like the unique index foods_user_barcode_idx: one live product per code
      if (b.barcode && state.foods.some((r) => r.barcode === b.barcode && r.deleted_at === null)) {
        await json(route, 409, { code: '23505', message: 'duplicate key value violates unique constraint "foods_user_barcode_idx"', details: null, hint: null });
        return true;
      }
      const row = { brand: null, barcode: null, basis: 'g', package_ml: null, serving_ml: null, value_origin: null, form: null, label_checked_at: null, extra_nutrients: {}, deleted_at: null, fiber_g_per100: null, ...b };
      state.foods.push(row);
      await json(route, 201, [row]);
      return true;
    }
    if (req.method() === 'PATCH') {
      const id = (url.searchParams.get('id') ?? '').replace('eq.', '');
      const row = state.foods.find((r) => r.id === id);
      const change = body();
      state.foodWrites.push({ method: 'PATCH', body: change });
      if (!row) {
        await json(route, 200, []);
        return true;
      }
      // the same unique index, for a changed code and for bringing a product back
      const nextCode = 'barcode' in change ? change.barcode : row.barcode;
      const nextDeleted = 'deleted_at' in change ? change.deleted_at : row.deleted_at;
      if (nextCode && nextDeleted === null && state.foods.some((r) => r !== row && r.barcode === nextCode && r.deleted_at === null)) {
        await json(route, 409, { code: '23505', message: 'duplicate key value violates unique constraint "foods_user_barcode_idx"', details: null, hint: null });
        return true;
      }
      // like the database trigger: changed values/origin/form take the tick away; "verified" only for label values
      const valueKeys = Object.keys(change).filter((k) => k.endsWith('_per100') || ['value_origin', 'form', 'extra_nutrients'].includes(k));
      const changed = valueKeys.some((k) => JSON.stringify(change[k]) !== JSON.stringify(row[k]));
      if (change.verification === 'verified' && (changed || (row.value_origin ?? change.value_origin) !== 'label')) {
        await json(route, 400, { code: 'P0001', message: 'verified needs label values', details: null, hint: null });
        return true;
      }
      Object.assign(row, change);
      if (changed && !('verification' in change)) row.verification = 'unverified';
      if (change.verification === 'verified') row.label_checked_at = '2026-12-16T10:00:00Z';
      await json(route, 200, [row]);
      return true;
    }
  }

  if (path === '/rest/v1/portions') {
    const id = (url.searchParams.get('reference_food_id') ?? '').replace('eq.', '');
    await json(route, 200, FAKE_PORTIONS.filter((p) => p.reference_food_id === id));
    return true;
  }

  if (path === '/rest/v1/log_entries') {
    const wantObject = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const reply = (rows: Row[]) => (wantObject ? (rows[0] ? json(route, 200, rows[0]) : json(route, 406, { code: 'PGRST116', message: 'no rows', details: null, hint: null })) : json(route, 200, rows));
    if (req.method() === 'GET' && url.searchParams.getAll('local_date').some((v) => v.startsWith('gte.') || v.startsWith('lte.'))) {
      // the weekly recalculation: a range of days, not deleted, paged along the id (a page of at most `limit` rows after `id`)
      state.rangeSelects.push(url.searchParams.get('select') ?? '');
      const days = url.searchParams.getAll('local_date');
      const from = days.find((d) => d.startsWith('gte.'))?.slice(4) ?? '0000-00-00';
      const to = days.find((d) => d.startsWith('lte.'))?.slice(4) ?? '9999-99-99';
      const after = (url.searchParams.get('id') ?? '').replace('gt.', '');
      const hit = state.rows
        .filter((r) => r.local_date >= from && r.local_date <= to && r.deleted_at === null && (!after || r.id > after))
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, Number(url.searchParams.get('limit') ?? 1000));
      await json(route, 200, hit.map((r) => ({ id: r.id, local_date: r.local_date, kcal: r.kcal ?? null, protein_g: r.protein_g ?? null })));
      return true;
    }
    if (req.method() === 'GET') {
      const day = url.searchParams.get('local_date')?.replace('eq.', '');
      const id = url.searchParams.get('id')?.replace('eq.', '');
      const onlyLive = url.searchParams.get('deleted_at') === 'is.null';
      const rows = state.rows.filter((r) => (!day || r.local_date === day) && (!id || r.id === id) && (!onlyLive || r.deleted_at === null));
      await reply(rows);
      return true;
    }
    if (req.method() === 'PATCH' && url.searchParams.has('dish_id')) {
      // a whole dish: its parts of one day and meal (delete: the not deleted ones; undo: the ones deleted at that very moment)
      state.patches.push(url.search);
      const q = (k: string) => (url.searchParams.get(k) ?? '').replace('eq.', '');
      const stamp = url.searchParams.get('deleted_at') ?? '';
      const hit = state.rows.filter((r) => r.dish_id === q('dish_id') && r.local_date === q('local_date') && r.meal === q('meal') && (stamp === 'is.null' ? r.deleted_at === null : r.deleted_at === stamp.replace('eq.', '')));
      for (const r of hit) Object.assign(r, body());
      await json(route, 200, hit.map((r) => ({ id: r.id })));
      return true;
    }
    if (req.method() === 'PATCH' && url.searchParams.has('batch_id')) {
      state.patches.push(url.search);
      const batch = (url.searchParams.get('batch_id') ?? '').replace('eq.', '');
      const hit = state.rows.filter((r) => r.batch_id === batch && (url.searchParams.get('deleted_at') !== 'is.null' || r.deleted_at === null));
      for (const r of hit) Object.assign(r, body());
      await json(route, 200, hit.map((r) => ({ id: r.id })));
      return true;
    }
    if (req.method() === 'PATCH') {
      state.patches.push(url.search);
      const id = (url.searchParams.get('id') ?? '').replace('eq.', '');
      const row = state.rows.find((r) => r.id === id);
      if (!row) {
        await reply([]);
        return true;
      }
      const change = body();
      if (('ml' in change && row.basis !== 'ml') || ('grams' in change && row.basis === 'ml')) {
        await json(route, 400, { code: 'PT400', message: 'unit_mismatch', details: null, hint: null });
        return true;
      }
      Object.assign(row, change);
      if ('ml' in change) {
        const f = pick(state, { food_id: row.food_id as string | undefined, off_food_id: row.off_food_id as string | undefined }) as Record<string, unknown>;
        Object.assign(row, { kcal: per(f.kcal_per100, row.ml as number), protein_g: per(f.protein_g_per100, row.ml as number), fat_g: per(f.fat_g_per100, row.ml as number), carbs_g: per(f.carbs_g_per100, row.ml as number) });
      }
      if ('grams' in change && row.reference_food_id) {
        const f = food(row.reference_food_id);
        Object.assign(row, { kcal: per(f.kcal_per100, row.grams as number), protein_g: per(f.protein_g_per100, row.grams as number), fat_g: per(f.fat_g_per100, row.grams as number), carbs_g: per(f.carbs_g_per100, row.grams as number) });
      }
      await reply([row]);
      return true;
    }
  }
  return false;
}
