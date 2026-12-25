// The personal key of the Apple Health import: the person's own key rows (row level security; ONLY the columns named below, never key_hash),
// making a key (`create_health_key`: key_id + the HASH, never the key) and revoking it (`revoke_health_key`).
// The secret key never comes into this file in any form but its hash, so it cannot reach a request, a log or an error.
// (Plain TypeScript without enums or constructor shortcuts, like the other data files.)
import { classifyFailure } from './diary.ts';
import { isKeyHash, isKeyId } from '../domain/import-key.ts';

export type HealthKeysErrorKind = 'offline' | 'auth' | 'failed';
/** `key_id_taken`: another key already has that public id (make another one); `null`: nothing the person can fix. */
export type HealthKeysReason = 'key_id_taken' | null;
export class HealthKeysError extends Error {
  kind: HealthKeysErrorKind;
  reason: HealthKeysReason;
  constructor(kind: HealthKeysErrorKind, reason: HealthKeysReason = null) {
    super(reason ?? kind);
    this.name = 'HealthKeysError';
    this.kind = kind;
    this.reason = reason;
  }
}

/** A key as the person sees it: no secret, no hash. */
export type HealthKey = { id: string; keyId: string; label: string | null; createdAt: string; lastUsedAt: string | null };

/** EVERY column but key_hash and user_id: `select *` is refused by the database for people. */
export const HEALTH_KEY_COLUMNS = 'id, key_id, label, created_at, last_used_at, revoked_at';

type HealthKeyRow = { id: string; key_id: string; label?: string | null; created_at: string; last_used_at?: string | null; revoked_at?: string | null };

export type HealthKeysApi = {
  /** The address the Shortcut posts to (`<project address>/functions/v1/health-import`). */
  address: string;
  /** The person's active (not revoked) key, or null. Throws HealthKeysError. */
  active(): Promise<HealthKey | null>;
  /** Saves a new key by its public id and hash and revokes the old one. The same call again returns the same key. Throws HealthKeysError (`key_id_taken`: ask with another id). */
  create(input: { keyId: string; keyHash: string }): Promise<HealthKey>;
  /** Revokes the key (again is harmless). Throws HealthKeysError. */
  revoke(id: string): Promise<void>;
};

type Reply = { data: unknown; error: { message?: string; code?: string; details?: string } | null; status?: number };
type Query = PromiseLike<Reply> & {
  is(column: string, value: null): Query;
  order(column: string, options?: { ascending: boolean }): Query;
  limit(count: number): Query;
  retry(enabled: boolean): Query;
};
/** The small part of the Supabase client used here; tests give a fake one. */
export type HealthKeysClient = {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<Reply>;
  from(table: 'health_import_keys'): { select(columns: string): Query };
};

const toKey = (r: HealthKeyRow): HealthKey => ({ id: r.id, keyId: r.key_id, label: r.label ?? null, createdAt: r.created_at, lastUsedAt: r.last_used_at ?? null });

/** `<project address>/functions/v1/health-import` (a trailing slash on the address is dropped). */
export const importAddress = (projectUrl: string): string => `${projectUrl.replace(/\/+$/, '')}/functions/v1/health-import`;

export function createHealthKeysApi(client: HealthKeysClient, projectUrl: string): HealthKeysApi {
  async function run(q: () => PromiseLike<Reply>): Promise<Reply> {
    let r: Reply;
    try {
      r = await q();
    } catch (e) {
      throw new HealthKeysError((typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError ? 'offline' : 'failed');
    }
    if (r.error) {
      if (/key_id_taken/.test(r.error.message ?? '')) throw new HealthKeysError('failed', 'key_id_taken');
      const kind = classifyFailure(r.error, r.status);
      throw new HealthKeysError(kind === 'conflict' ? 'failed' : kind);
    }
    return r;
  }

  return {
    address: importAddress(projectUrl),

    async active() {
      const r = await run(() => client.from('health_import_keys').select(HEALTH_KEY_COLUMNS).is('revoked_at', null).order('created_at', { ascending: false }).limit(1).retry(false));
      const row = Array.isArray(r.data) ? (r.data[0] as HealthKeyRow | undefined) : undefined;
      return row ? toKey(row) : null;
    },

    async create({ keyId, keyHash }) {
      // refused here already: a wrong shape would only come back as an error from the database
      if (!isKeyId(keyId) || !isKeyHash(keyHash)) throw new HealthKeysError('failed');
      const r = await run(() => client.rpc('create_health_key', { p_key_id: keyId, p_key_hash: keyHash, p_label: null }));
      const row = (Array.isArray(r.data) ? r.data[0] : r.data) as HealthKeyRow | null | undefined;
      if (!row || typeof row !== 'object' || typeof row.id !== 'string' || typeof row.key_id !== 'string') throw new HealthKeysError('failed');
      return toKey(row);
    },

    async revoke(id) {
      await run(() => client.rpc('revoke_health_key', { p_id: id }));
    },
  };
}
