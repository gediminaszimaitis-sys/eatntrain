// The server role (service_role) and the Apple Health import, through the REAL API of Supabase's LOCAL stack (GitHub Actions job "database").
// service_role BYPASSES row level security, so what protects the weights and the key hashes is the absence of table rights: the server role
// may only RUN health_import. Run: npm run test:db (SUPABASE_URL, SUPABASE_KEY and the local service key set). Only against a local stack.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const key = process.env.SUPABASE_KEY ?? process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_KEY ?? process.env.SERVICE_ROLE_KEY ?? process.env.SECRET_KEY;
assert.ok(url && key && serviceKey, 'Nustatyk SUPABASE_URL, SUPABASE_KEY ir vietinį tarnybos raktą.');
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'Šis testas leidžiamas tik prieš VIETINĘ Supabase.');

const A = { email: 'testas.a@example.invalid', password: 'Testas-A-12345' };
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const server = () => createClient(url, serviceKey, opts);
const visitor = () => createClient(url, key, opts);

/** PostgREST answers a table without rights with 401/403 and the Postgres code 42501 (permission denied). */
const denied = (r) => r.error !== null && (r.error.code === '42501' || r.status === 401 || r.status === 403);

describe('the server role and the import (real API)', () => {
  let a;
  before(async () => {
    a = visitor();
    const { error } = await a.auth.signInWithPassword(A);
    assert.equal(error, null, error?.message);
    // a weight of A, so that "denied" can not be an empty table
    const w = await a.rpc('log_measurement', { p_client_id: crypto.randomUUID(), p_kind: 'weight', p_amount: 82400 });
    assert.equal(w.error, null, w.error?.message);
  });

  it('service_role CANNOT read, write or delete measurements, although it bypasses row level security', async () => {
    const s = server();
    assert.ok(denied(await s.from('measurements').select('amount').limit(1)), 'select amount');
    assert.ok(denied(await s.from('measurements').select('*').limit(1)), 'select *');
    assert.ok(denied(await s.from('measurements').insert({ user_id: crypto.randomUUID(), kind: 'weight', amount: 80000, client_id: crypto.randomUUID() })), 'insert');
    assert.ok(denied(await s.from('measurements').update({ amount: 1 }).eq('kind', 'weight')), 'update');
    assert.ok(denied(await s.from('measurements').delete().eq('kind', 'weight')), 'delete');
  });

  it('service_role CANNOT read or write health_import_keys (the hash stays unreadable)', async () => {
    const s = server();
    assert.ok(denied(await s.from('health_import_keys').select('key_hash').limit(1)), 'select key_hash');
    assert.ok(denied(await s.from('health_import_keys').select('*').limit(1)), 'select *');
    assert.ok(denied(await s.from('health_import_keys').insert({ user_id: crypto.randomUUID(), key_id: 'abcdefgh', key_hash: 'a'.repeat(64) })), 'insert');
    assert.ok(denied(await s.from('health_import_keys').update({ revoked_at: new Date().toISOString() }).eq('key_id', 'abcdefgh')), 'update');
    assert.ok(denied(await s.from('health_import_keys').delete().eq('key_id', 'abcdefgh')), 'delete');
  });

  it('people and visitors cannot run health_import; the server role can, and an unknown key gets the same "unauthorized" as any bad key', async () => {
    const records = [{ kind: 'weight', amount: 80000, measured_at: new Date().toISOString(), source: 'apple_health_shortcut', external_key: 'weight:1:80000' }];
    const args = { p_key_id: 'abcdefgh', p_key_hash: 'a'.repeat(64), p_records: records };
    assert.ok(denied(await a.rpc('health_import', args)), 'signed-in person');
    assert.ok(denied(await visitor().rpc('health_import', args)), 'visitor');
    const ok = await server().rpc('health_import', args);
    assert.equal(ok.error, null, ok.error?.message);
    assert.deepEqual(ok.data, { ok: false, reason: 'unauthorized' });
  });

  it('a person can read their own key rows but never the hash column', async () => {
    const own = await a.from('health_import_keys').select('id, key_id, label, created_at, last_used_at, revoked_at');
    assert.equal(own.error, null, own.error?.message);
    const hash = await a.from('health_import_keys').select('key_hash');
    assert.ok(hash.error !== null, 'key_hash is refused');
    const star = await a.from('health_import_keys').select('*');
    assert.ok(star.error !== null, 'select * is refused (it would include key_hash)');
  });
});
