// The AI bookkeeping (ai_usage and ai_reserve / ai_finish / ai_fail) through the real API of Supabase's LOCAL stack, with
// the same calls and parameter names the Edge Function photo-log uses. Run: npm run test:db
// (SUPABASE_URL, SUPABASE_KEY and the local service key must be set; the service key is never used against anything but the local stack).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const key = process.env.SUPABASE_KEY ?? process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_KEY ?? process.env.SERVICE_ROLE_KEY ?? process.env.SECRET_KEY;
assert.ok(url && key && serviceKey, 'Nustatyk SUPABASE_URL, SUPABASE_KEY ir vietinį tarnybos raktą.');
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'Šis testas leidžiamas tik prieš VIETINĘ Supabase.');

const A = { email: 'testas.a@example.invalid', password: 'Testas-A-12345' };
const B = { email: 'testas.b@example.invalid', password: 'Testas-B-12345' };
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const fresh = () => createClient(url, key, opts);
async function signedIn(who) {
  const c = fresh();
  const { data, error } = await c.auth.signInWithPassword(who);
  assert.equal(error, null, error?.message);
  return { c, id: data.user.id };
}

describe('ai_usage through the API', () => {
  const server = createClient(url, serviceKey, opts);
  const made = [];
  let a, b;
  before(async () => {
    a = await signedIn(A);
    b = await signedIn(B);
  });
  after(async () => {
    for (const id of made) await server.from('ai_usage').delete().eq('request_id', id);
  });
  const reserve = (user, rid, day = 100, month = 1000) => {
    made.push(rid);
    return server.rpc('ai_reserve', { p_user: user, p_request_id: rid, p_day_limit: day, p_month_limit: month, p_model: 'model-x' });
  };

  it('the server reserves, finishes, and the same request id returns the saved answer', async () => {
    const rid = randomUUID();
    const r1 = await reserve(a.id, rid);
    assert.equal(r1.error, null, r1.error?.message);
    assert.equal(r1.data.state, 'go');
    assert.equal((await reserve(a.id, rid)).data.state, 'running');
    const f = await server.rpc('ai_finish', { p_user: a.id, p_request_id: rid, p_input_tokens: 1200, p_output_tokens: 300, p_cost_usd: 0.012, p_response: { items: [] }, p_keep_hours: 24 });
    assert.equal(f.error, null, f.error?.message);
    const again = await reserve(a.id, rid);
    assert.equal(again.data.state, 'done');
    assert.deepEqual(again.data.response, { items: [] });
  });

  it('a failed call is recorded and may be tried again with the same id', async () => {
    const rid = randomUUID();
    assert.equal((await reserve(a.id, rid)).data.state, 'go');
    const f = await server.rpc('ai_fail', { p_user: a.id, p_request_id: rid, p_error_kind: 'timeout', p_input_tokens: null, p_output_tokens: null, p_cost_usd: null });
    assert.equal(f.error, null, f.error?.message);
    assert.equal((await reserve(a.id, rid)).data.state, 'go');
  });

  it('many requests at the same moment cannot get past the limit', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => reserve(b.id, randomUUID(), 3, 1000)));
    const states = results.map((r) => r.data?.state);
    assert.equal(states.filter((s) => s === 'go').length, 3, states.join(','));
    assert.equal(states.filter((s) => s === 'day_limit').length, 5, states.join(','));
  });

  it('a signed-in person reads only their own rows, and cannot write or call the server functions', async () => {
    const mine = await a.c.from('ai_usage').select('user_id');
    assert.equal(mine.error, null);
    assert.ok(mine.data.length >= 1);
    assert.ok(mine.data.every((r) => r.user_id === a.id));
    const others = await b.c.from('ai_usage').select('user_id');
    assert.ok(others.data.every((r) => r.user_id === b.id));

    const ins = await a.c.from('ai_usage').insert({ user_id: a.id, request_id: randomUUID(), local_date: '2026-01-01', month_start: '2026-01-01' });
    assert.ok(ins.error, 'rašyti negalima');
    const upd = await a.c.from('ai_usage').update({ cost_usd: 0 }).eq('user_id', a.id).select();
    assert.ok(upd.error || upd.data.length === 0, 'keisti negalima');
    const del = await a.c.from('ai_usage').delete().eq('user_id', a.id).select();
    assert.ok(del.error || del.data.length === 0, 'trinti negalima');
    const call = await a.c.rpc('ai_reserve', { p_user: a.id, p_request_id: randomUUID(), p_day_limit: 1000, p_month_limit: 1000, p_model: 'x' });
    assert.ok(call.error, 'programa funkcijų kviesti negali');
    assert.equal((await fresh().from('ai_usage').select('id')).data?.length ?? 0, 0, 'neprisijungęs nemato nieko');
  });
});
