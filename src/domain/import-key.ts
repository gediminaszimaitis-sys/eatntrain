// The personal key of the Apple Health import (Shortcuts). Pure code: no React, no Supabase.
// A key looks like  eth_<8 characters key_id>_<random part>.  The app makes it HERE (crypto.getRandomValues, at least 32 bytes), shows it ONCE
// and sends the database only key_id (the public part) and key_hash (SHA-256 of the WHOLE key text, 64 lowercase hex characters).
// The key itself must never be stored, logged or sent: see src/data/health-keys.ts.
// (Plain TypeScript without enums or constructor shortcuts, like the other data and domain files.)

/** The random source (Web Crypto). Tests give their own. */
export type CryptoLike = {
  getRandomValues<T extends Uint8Array>(array: T): T;
  subtle: { digest(algorithm: 'SHA-256', data: Uint8Array): Promise<ArrayBuffer> };
};

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** The characters of key_id (64 of them: the same set as the database checks, [A-Za-z0-9_-]). */
export const KEY_ID_ALPHABET = BASE64URL;
export const KEY_ID_LENGTH = 8;
/** The random part is made of this many random bytes (256 bits): 43 base64url characters without padding. */
export const KEY_RANDOM_BYTES = 32;

/** The same checks as the database (create_health_key) and the Edge Function (health-import). */
export const KEY_ID_RE = /^[A-Za-z0-9_-]{8}$/;
export const KEY_HASH_RE = /^[0-9a-f]{64}$/;
export const KEY_RE = /^eth_([A-Za-z0-9_-]{8})_([A-Za-z0-9_-]{43,})$/;

export const isKeyId = (v: unknown): v is string => typeof v === 'string' && KEY_ID_RE.test(v);
export const isKeyHash = (v: unknown): v is string => typeof v === 'string' && KEY_HASH_RE.test(v);
export const isImportKey = (v: unknown): v is string => typeof v === 'string' && KEY_RE.test(v);

/** `n` characters of `alphabet`, each chosen without bias: a random byte at or above the largest multiple of the alphabet size is thrown away (rejection sampling). */
export function randomChars(alphabet: string, n: number, crypto: Pick<CryptoLike, 'getRandomValues'>): string {
  if (alphabet.length < 2 || alphabet.length > 256) throw new Error('alphabet size');
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  let out = '';
  while (out.length < n) {
    const bytes = crypto.getRandomValues(new Uint8Array(Math.max(16, (n - out.length) * 2)));
    for (let i = 0; i < bytes.length && out.length < n; i += 1) {
      if (bytes[i] < limit) out += alphabet[bytes[i] % alphabet.length];
    }
  }
  return out;
}

/** base64url (RFC 4648 §5) without padding. */
export function base64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += BASE64URL[a >> 2] + BASE64URL[((a & 3) << 4) | (b >> 4)];
    if (i + 1 < bytes.length) out += BASE64URL[((b & 15) << 2) | (c >> 6)];
    if (i + 2 < bytes.length) out += BASE64URL[c & 63];
  }
  return out;
}

/** The pieces of a new key. `key` is the secret: show it once and drop it. */
export type NewImportKey = { key: string; keyId: string; keyHash: string };

/** Lower case hexadecimal SHA-256 of a text (the key as a whole, as the function computes it). */
export async function hashKey(key: string, crypto: Pick<CryptoLike, 'subtle'> = webCrypto()): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function webCrypto(): CryptoLike {
  const c = (globalThis as { crypto?: CryptoLike }).crypto;
  if (!c || typeof c.getRandomValues !== 'function' || !c.subtle) throw new Error('no_crypto');
  return c;
}

/** A new random key with its public id and its hash. Everything random comes from crypto.getRandomValues. */
export async function makeImportKey(crypto: CryptoLike = webCrypto()): Promise<NewImportKey> {
  const keyId = randomChars(KEY_ID_ALPHABET, KEY_ID_LENGTH, crypto);
  const random = base64url(crypto.getRandomValues(new Uint8Array(KEY_RANDOM_BYTES)));
  const key = `eth_${keyId}_${random}`;
  return { key, keyId, keyHash: await hashKey(key, crypto) };
}

/** The same random part with another key_id (when the database says that key_id is taken): a new hash, the secret part is kept. */
export async function withNewKeyId(old: NewImportKey, crypto: CryptoLike = webCrypto()): Promise<NewImportKey> {
  const match = KEY_RE.exec(old.key);
  if (!match) throw new Error('bad_key');
  const keyId = randomChars(KEY_ID_ALPHABET, KEY_ID_LENGTH, crypto);
  const key = `eth_${keyId}_${match[2]}`;
  return { key, keyId, keyHash: await hashKey(key, crypto) };
}
