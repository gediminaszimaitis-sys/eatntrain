import { base64url, hashKey, isImportKey, KEY_RE, makeImportKey, randomChars, withNewKeyId, type CryptoLike } from '@/domain/import-key';

const nodeCrypto = globalThis.crypto as unknown as CryptoLike;
/** A "random" source that returns the given bytes in turn (and wraps around). */
const fixed = (bytes: number[]): CryptoLike => {
  let i = 0;
  return {
    getRandomValues: <T extends Uint8Array>(a: T) => {
      for (let k = 0; k < a.length; k += 1) a[k] = bytes[i++ % bytes.length];
      return a;
    },
    subtle: nodeCrypto.subtle,
  };
};

describe('import key', () => {
  it('hashKey is the lower case hex SHA-256 of the whole text (known vectors)', async () => {
    expect(await hashKey('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await hashKey('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('base64url has no padding and uses - and _ (RFC 4648 vectors)', () => {
    expect(base64url(new Uint8Array([]))).toBe('');
    expect(base64url(new TextEncoder().encode('f'))).toBe('Zg');
    expect(base64url(new TextEncoder().encode('fo'))).toBe('Zm8');
    expect(base64url(new TextEncoder().encode('foo'))).toBe('Zm9v');
    expect(base64url(new Uint8Array([0xfb, 0xff, 0xfe]))).toBe('-__-');
  });

  it('makes a key in the shape the function and the database accept', async () => {
    const k = await makeImportKey(nodeCrypto);
    expect(k.key).toMatch(KEY_RE);
    expect(isImportKey(k.key)).toBe(true);
    expect(k.keyId).toMatch(/^[A-Za-z0-9_-]{8}$/);
    expect(k.key.startsWith(`eth_${k.keyId}_`)).toBe(true);
    expect(k.key.slice(`eth_${k.keyId}_`.length)).toHaveLength(43); // 32 random bytes
    expect(k.keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(k.keyHash).toBe(await hashKey(k.key));
  });

  it('uses 32 random bytes for the secret and never repeats', async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i += 1) seen.add((await makeImportKey(nodeCrypto)).key);
    expect(seen.size).toBe(20);
    const spy = jest.fn(<T extends Uint8Array>(a: T) => nodeCrypto.getRandomValues(a));
    await makeImportKey({ getRandomValues: spy, subtle: nodeCrypto.subtle });
    expect(spy.mock.calls.some(([a]) => a.length === 32)).toBe(true);
  });

  it('rejection sampling: a byte that would favour the first characters is thrown away', () => {
    // 64 characters divide 256 evenly, so nothing is thrown away: byte 65 -> index 1
    expect(randomChars('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', 2, fixed([0, 65]))).toBe('AB');
    // 10 characters: limit is 250; bytes 250..255 are dropped
    expect(randomChars('0123456789', 3, fixed([255, 250, 7, 13, 251, 20]))).toBe('730');
  });

  it('withNewKeyId keeps the secret part and gives a fresh id and hash', async () => {
    const a = await makeImportKey(nodeCrypto);
    const b = await withNewKeyId(a, nodeCrypto);
    expect(b.key.split('_').slice(2).join('_')).toBe(a.key.split('_').slice(2).join('_'));
    expect(b.keyHash).toBe(await hashKey(b.key));
    expect(b.keyId).not.toBe(a.keyId);
    await expect(withNewKeyId({ ...a, key: 'nope' }, nodeCrypto)).rejects.toThrow('bad_key');
  });

  it('refuses shapes the server refuses', () => {
    expect(isImportKey('eth_abcdefgh_' + 'a'.repeat(42))).toBe(false);
    expect(isImportKey('eth_abcdefg_' + 'a'.repeat(43))).toBe(false);
    expect(isImportKey('eth_abcdefgh_' + 'a'.repeat(43))).toBe(true);
    expect(isImportKey(42)).toBe(false);
  });
});
