import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { HealthKeysError, type HealthKey, type HealthKeysApi } from '@/data/health-keys';
import { lt } from '@/i18n/lt';
import { SourceTag } from '@/features/profile/source-tag';
import { AccountProvider } from '@/features/profile/account-context';
import { HealthImportCard } from '@/features/profile/health-import-card';
import { resetTestWorld } from '@/test-utils/helpers';

const realSetTimeout = globalThis.setTimeout; // the real one: the browser's hashing finishes on a real thread, not on the fake clock
/** Lets real time pass (a few ticks) so that crypto.subtle can finish. */
const settleReal = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise<void>((r) => realSetTimeout(r, 15)); });
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const KEY: HealthKey = { id: 'k1', keyId: 'abcd1234', label: null, createdAt: '2026-12-20T09:00:00Z', lastUsedAt: null };
const ADDRESS = 'https://abc.supabase.co/functions/v1/health-import';

function setup(over: Partial<HealthKeysApi> = {}) {
  const healthKeys: HealthKeysApi = {
    address: ADDRESS,
    active: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue(KEY),
    revoke: jest.fn().mockResolvedValue(undefined),
    ...over,
  };
  const apis = { targets: {} as never, usage: {} as never, export: {} as never, goals: {} as never, measurements: {} as never, healthKeys };
  return { healthKeys, view: <AccountProvider apis={apis}><HealthImportCard /></AccountProvider> };
}
const press = async (name: string) => { await fireEvent.press(screen.getByRole('button', { name })); await settle(); await settleReal(); await settle(); };

describe('Profilis: Apple Sveikatos importas', () => {
  beforeEach(() => {
    resetTestWorld();
    jest.useFakeTimers({ now: new Date('2026-12-25T10:00:00Z') });
    jest.replaceProperty(Platform, 'OS', 'web');
  });
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  it('shows loading, then "no key" with a create button', async () => {
    const { view } = setup({ active: jest.fn(() => new Promise<HealthKey | null>(() => {})) });
    await render(view);
    expect(screen.getByText(lt.states.loading)).toBeTruthy();
  });

  it('no key yet: says so', async () => {
    const { view } = setup();
    await render(view);
    await settle();
    expect(screen.getByText(lt.healthImport.noKey)).toBeTruthy();
    expect(screen.getByRole('button', { name: lt.healthImport.create })).toBeTruthy();
  });

  it('load error with retry', async () => {
    const active = jest.fn().mockRejectedValueOnce(new HealthKeysError('offline')).mockResolvedValue(null);
    const { view } = setup({ active });
    await render(view);
    await settle();
    expect(screen.getByText('⚠ ' + lt.healthImport.loadOffline)).toBeTruthy();
    await press(lt.healthImport.retry);
    expect(screen.getByText(lt.healthImport.noKey)).toBeTruthy();
  });

  it('create: sends only id and hash, shows the key once, "Išsaugojau" removes it for good', async () => {
    const { view, healthKeys } = setup();
    await render(view);
    await settle();
    await press(lt.healthImport.create);
    const args = (healthKeys.create as jest.Mock).mock.calls[0][0] as { keyId: string; keyHash: string };
    expect(Object.keys(args).sort()).toEqual(['keyHash', 'keyId']);
    const shown = screen.getByTestId('health-key-value').props.children as string;
    expect(shown).toMatch(/^eth_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{43}$/);
    expect(shown.startsWith(`eth_${args.keyId}_`)).toBe(true);
    expect(JSON.stringify(args)).not.toContain(shown);
    expect(screen.getByText('⚠ ' + lt.healthImport.shownWarn)).toBeTruthy();
    expect(screen.getByText(lt.healthImport.shownWarn2)).toBeTruthy();
    expect(screen.getByText(ADDRESS)).toBeTruthy();
    await press(lt.healthImport.saved);
    expect(screen.queryByTestId('health-key-value')).toBeNull();
    expect(screen.queryByText(shown)).toBeNull();
  });

  it('the key is in no storage and no console output', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { view } = setup();
    await render(view);
    await settle();
    await press(lt.healthImport.create);
    const shown = screen.getByTestId('health-key-value').props.children as string;
    const secret = shown.split('_').slice(2).join('_');
    for (const s of [log, warn, error]) expect(JSON.stringify(s.mock.calls)).not.toContain(secret);
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    if (ls) expect(JSON.stringify({ ...ls })).not.toContain(secret);
  });

  it('copy buttons write the key and the address to the clipboard', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { view } = setup();
    await render(view);
    await settle();
    await press(lt.healthImport.create);
    const shown = screen.getByTestId('health-key-value').props.children as string;
    await press(lt.healthImport.copyKey);
    expect(writeText).toHaveBeenLastCalledWith(shown);
    await press(lt.healthImport.copyAddress);
    expect(writeText).toHaveBeenLastCalledWith(ADDRESS);
    expect(screen.getByText(lt.healthImport.copied)).toBeTruthy();
  });

  it('a failed save is repeated with the SAME key (one tap never makes two keys)', async () => {
    const create = jest.fn().mockRejectedValueOnce(new HealthKeysError('offline')).mockResolvedValue(KEY);
    const { view } = setup({ create });
    await render(view);
    await settle();
    await press(lt.healthImport.create);
    expect(screen.getByText('⚠ ' + lt.healthImport.errOffline)).toBeTruthy();
    expect(screen.queryByTestId('health-key-value')).toBeNull(); // not shown before it is saved
    await press(lt.healthImport.retry);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][0]).toEqual(create.mock.calls[0][0]);
    expect(screen.getByTestId('health-key-value')).toBeTruthy();
  });

  it('key_id_taken: another id is made once, the secret part stays', async () => {
    const create = jest.fn().mockRejectedValueOnce(new HealthKeysError('failed', 'key_id_taken')).mockResolvedValue(KEY);
    const { view } = setup({ create });
    await render(view);
    await settle();
    await press(lt.healthImport.create);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][0].keyId).not.toBe(create.mock.calls[0][0].keyId);
    const shown = screen.getByTestId('health-key-value').props.children as string;
    expect(shown.startsWith(`eth_${create.mock.calls[1][0].keyId}_`)).toBe(true);
  });

  it('an active key: no secret, only label data; replacing asks first and warns', async () => {
    const { view, healthKeys } = setup({ active: jest.fn().mockResolvedValue(KEY) });
    await render(view);
    await settle();
    expect(screen.getByText(lt.healthImport.keyIdLine('abcd1234'))).toBeTruthy();
    expect(screen.getByText(lt.healthImport.neverUsed)).toBeTruthy();
    expect(screen.queryByTestId('health-key-value')).toBeNull();
    await press(lt.healthImport.replaceTitle);
    expect(screen.getByText('⚠ ' + lt.healthImport.replaceWarn)).toBeTruthy();
    expect(healthKeys.create).not.toHaveBeenCalled();
    await press(lt.healthImport.cancel);
    expect(healthKeys.create).not.toHaveBeenCalled();
  });

  it('a used key shows when it was last used', async () => {
    const { view } = setup({ active: jest.fn().mockResolvedValue({ ...KEY, lastUsedAt: '2026-12-24T20:00:00Z' }) });
    await render(view);
    await settle();
    expect(screen.getByText(lt.healthImport.lastUsedLine('gruodžio 24 d.'))).toBeTruthy();
  });

  it('revoke asks first; then revokes and shows "no key"', async () => {
    const active = jest.fn().mockResolvedValueOnce(KEY).mockResolvedValue(null);
    const { view, healthKeys } = setup({ active });
    await render(view);
    await settle();
    await press(lt.healthImport.revoke);
    expect(healthKeys.revoke).not.toHaveBeenCalled();
    await press(lt.healthImport.revokeYes);
    expect(healthKeys.revoke).toHaveBeenCalledWith('k1');
    expect(screen.getByText(lt.healthImport.noKey)).toBeTruthy();
  });

  it('revoke failure shows an error and can be repeated', async () => {
    const revoke = jest.fn().mockRejectedValueOnce(new HealthKeysError('auth')).mockResolvedValue(undefined);
    const { view } = setup({ active: jest.fn().mockResolvedValue(KEY), revoke });
    await render(view);
    await settle();
    await press(lt.healthImport.revoke);
    await press(lt.healthImport.revokeYes);
    expect(screen.getByText('⚠ ' + lt.healthImport.errAuth)).toBeTruthy();
    await press(lt.healthImport.retry);
    expect(revoke).toHaveBeenCalledTimes(2);
  });

  it('the sketch build (no account) shows nothing', async () => {
    await render(<AccountProvider apis={null}><HealthImportCard /></AccountProvider>);
    expect(screen.queryByText(lt.healthImport.title)).toBeNull();
  });

  it('the instructions are there and carry the important notes', async () => {
    const { view } = setup();
    await render(view);
    await settle();
    await fireEvent.press(screen.getByText(lt.healthImport.howTitle));
    expect(screen.getByText(lt.healthImport.locked)).toBeTruthy();
    expect(screen.getByText(lt.healthImport.key)).toBeTruthy();
    for (const phrase of ['Find Health Samples', 'Repeat with Each', 'Get Contents of URL', 'Authorization', 'Bearer', 'Content-Type', 'ISO 8601', 'Personal Automation', 'Run Immediately']) {
      expect(lt.healthImport.steps.join(' ')).toContain(phrase);
    }
    expect(lt.healthImport.first.join(' ')).toMatch(/100/);
    expect(lt.healthImport.first.join(' ')).toMatch(/500/);
    expect(lt.healthImport.first.join(' ')).toMatch(/30 dienų/);
    expect(lt.healthImport.first.join(' ')).toMatch(/365/);
    for (const r of ['bad_unit', 'bad_date', 'out_of_range', 'own_source', 'unauthorized']) expect(lt.healthImport.reasons.join(' ')).toContain(r);
  });
});

describe('source tag', () => {
  it('manual: nothing', async () => {
    await render(<SourceTag source="manual" />);
    expect(screen.queryByText(lt.healthImport.tagApple)).toBeNull();
    expect(screen.queryByText(lt.healthImport.tagImported)).toBeNull();
  });
  it('Apple import: "Apple Sveikata"', async () => {
    await render(<SourceTag source="apple_health_shortcut" />);
    expect(screen.getByText(lt.healthImport.tagApple)).toBeTruthy();
  });
  it('an unknown (future) source: "Importuota"', async () => {
    await render(<SourceTag source="something_new" />);
    expect(screen.getByText(lt.healthImport.tagImported)).toBeTruthy();
  });
});
