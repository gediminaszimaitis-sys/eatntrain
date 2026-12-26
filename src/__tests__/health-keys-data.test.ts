import { createHealthKeysApi, HEALTH_KEY_COLUMNS, HealthKeysError, importAddress, type HealthKeysClient } from '@/data/health-keys';

type Reply = { data: unknown; error: { message?: string; code?: string } | null; status?: number };
const KEY_ID = 'abcd1234';
const HASH = 'a'.repeat(64);
const SECRET = 'eth_abcd1234_' + 'S'.repeat(43);

function fake(replies: (Reply | Error)[]) {
  const calls: { op: string; args: unknown }[] = [];
  const next = () => {
    const r = replies.shift() ?? { data: null, error: null };
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  };
  const chain = (): never => {
    const q: Record<string, unknown> = {
      is: (...a: unknown[]) => (calls.push({ op: 'is', args: a }), q),
      order: (...a: unknown[]) => (calls.push({ op: 'order', args: a }), q),
      limit: (...a: unknown[]) => (calls.push({ op: 'limit', args: a }), q),
      retry: (...a: unknown[]) => (calls.push({ op: 'retry', args: a }), q),
      then: (ok: never, bad: never) => next().then(ok, bad),
    };
    return q as never;
  };
  const client: HealthKeysClient = {
    rpc: (name, args) => (calls.push({ op: `rpc ${name}`, args }), next()),
    from: () => ({ select: (columns: string) => (calls.push({ op: 'select', args: columns }), chain()) }),
  };
  return { client, calls };
}
const ROW = { id: 'k1', key_id: KEY_ID, label: null, created_at: '2026-12-25T09:00:00Z', last_used_at: null, revoked_at: null };

describe('health keys data', () => {
  it('asks only for named columns (never key_hash, never *)', async () => {
    const f = fake([{ data: [ROW], error: null }]);
    const key = await createHealthKeysApi(f.client, 'https://x.supabase.co').active();
    expect(key).toEqual({ id: 'k1', keyId: KEY_ID, label: null, createdAt: '2026-12-25T09:00:00Z', lastUsedAt: null });
    const select = f.calls.find((c) => c.op === 'select');
    expect(select?.args).toBe(HEALTH_KEY_COLUMNS);
    expect(HEALTH_KEY_COLUMNS).not.toMatch(/key_hash|\*/);
  });

  it('no key: null', async () => {
    expect(await createHealthKeysApi(fake([{ data: [], error: null }]).client, 'https://x.co').active()).toBeNull();
  });

  it('create sends exactly key_id, hash and no label; the secret is not part of any call', async () => {
    const f = fake([{ data: ROW, error: null }]);
    await createHealthKeysApi(f.client, 'https://x.co').create({ keyId: KEY_ID, keyHash: HASH });
    expect(f.calls).toEqual([{ op: 'rpc create_health_key', args: { p_key_id: KEY_ID, p_key_hash: HASH, p_label: null } }]);
    expect(JSON.stringify(f.calls)).not.toContain(SECRET);
    expect(JSON.stringify(f.calls)).not.toContain('S'.repeat(43));
  });

  it('refuses a wrong shape without calling the database', async () => {
    const f = fake([]);
    const api = createHealthKeysApi(f.client, 'https://x.co');
    await expect(api.create({ keyId: 'short', keyHash: HASH })).rejects.toBeInstanceOf(HealthKeysError);
    await expect(api.create({ keyId: KEY_ID, keyHash: 'ABC' })).rejects.toBeInstanceOf(HealthKeysError);
    await expect(api.create({ keyId: KEY_ID, keyHash: SECRET })).rejects.toBeInstanceOf(HealthKeysError);
    expect(f.calls).toHaveLength(0);
  });

  it('maps errors: key_id_taken, offline, auth, other', async () => {
    const api = (r: Reply | Error) => createHealthKeysApi(fake([r]).client, 'https://x.co');
    await expect(api({ data: null, error: { message: 'key_id_taken', code: 'PT409' }, status: 409 }).create({ keyId: KEY_ID, keyHash: HASH })).rejects.toMatchObject({ kind: 'failed', reason: 'key_id_taken' });
    await expect(api(new TypeError('Failed to fetch')).create({ keyId: KEY_ID, keyHash: HASH })).rejects.toMatchObject({ kind: 'offline', reason: null });
    await expect(api({ data: null, error: { message: 'not_signed_in', code: 'PT401' }, status: 401 }).revoke('k1')).rejects.toMatchObject({ kind: 'auth' });
    await expect(api({ data: null, error: { message: 'boom' }, status: 500 }).revoke('k1')).rejects.toMatchObject({ kind: 'failed' });
  });

  it('revoke calls revoke_health_key with the row id', async () => {
    const f = fake([{ data: null, error: null }]);
    await createHealthKeysApi(f.client, 'https://x.co').revoke('k1');
    expect(f.calls).toEqual([{ op: 'rpc revoke_health_key', args: { p_id: 'k1' } }]);
  });

  it('the address is the project address plus /functions/v1/health-import', () => {
    expect(importAddress('https://abc.supabase.co')).toBe('https://abc.supabase.co/functions/v1/health-import');
    expect(importAddress('https://abc.supabase.co/')).toBe('https://abc.supabase.co/functions/v1/health-import');
  });
});
