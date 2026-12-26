import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { ExportError, type CopyFile, type ExportApi } from '@/data/export';
import { COPY_TABLES, type CopyCounts } from '@/domain/json-copy';
import { lt } from '@/i18n/lt';
import { AccountProvider } from '@/features/profile/account-context';
import { ExportCard } from '@/features/profile/export-card';
import { resetTestWorld } from '@/test-utils/helpers';

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const counts = (over: Partial<CopyCounts> = {}): CopyCounts => ({ ...(Object.fromEntries(COPY_TABLES.map((t) => [t, 0])) as CopyCounts), ...over });
const file = (over: Partial<CopyCounts> = {}): CopyFile => ({ json: '{"format":"eatntrain-json-copy-1"}', counts: counts(over), skipped: [] });
const apis = (build: ExportApi['build']) => ({ targets: { forDay: jest.fn(), save: jest.fn(), saveCalculated: jest.fn() }, usage: { month: jest.fn() }, export: { build }, goals: { load: jest.fn(), saveProfile: jest.fn(), saveWeight: jest.fn() }, measurements: { list: jest.fn(), log: jest.fn(), setDeleted: jest.fn() }, healthKeys: { address: '', active: jest.fn(), create: jest.fn(), revoke: jest.fn() } });
const button = () => screen.getByRole('button', { name: lt.exportCopy.button });

describe('Profilis: Atsisiųsti visus duomenis', () => {
  beforeEach(() => {
    resetTestWorld();
    jest.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z') });
    jest.replaceProperty(Platform, 'OS', 'web');
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('says what the file is and warns that it holds real data, before anything is read', async () => {
    const build = jest.fn();
    await render(<AccountProvider apis={apis(build)}><ExportCard download={jest.fn()} /></AccountProvider>);
    expect(screen.getByText(lt.exportCopy.hint)).toBeTruthy();
    expect(screen.getByText(new RegExp('tikri jūsų duomenys'))).toBeTruthy();
    expect(build).not.toHaveBeenCalled();
  });

  it('a table the database does not have yet is shown as "dar nėra" with a note (never a silent 0), and the file is still handed over', async () => {
    const download = jest.fn(() => true);
    const build = jest.fn().mockResolvedValue({ ...file({ log_entries: 14 }), skipped: ['measurements'] });
    await render(<AccountProvider apis={apis(build)}><ExportCard download={download} /></AccountProvider>);
    await fireEvent.press(button());
    await settle();
    expect(download).toHaveBeenCalledTimes(1);
    expect(screen.getByText(lt.exportCopy.notYet)).toBeTruthy();
    expect(screen.getByText(lt.exportCopy.skippedNote)).toBeTruthy();
  });

  it('one tap: builds the file, hands it to the browser with the dated name, and shows the rows per table', async () => {
    const download = jest.fn(() => true);
    const build = jest.fn().mockResolvedValue(file({ log_entries: 14, foods: 6, targets: 1, profiles: 1, ai_usage: 6 }));
    await render(<AccountProvider apis={apis(build)}><ExportCard download={download} /></AccountProvider>);
    await fireEvent.press(button());
    await settle();
    expect(download).toHaveBeenCalledWith('eatntrain-kopija-2026-12-24.json', '{"format":"eatntrain-json-copy-1"}');
    expect(screen.getByText(lt.exportCopy.doneTitle('eatntrain-kopija-2026-12-24.json'))).toBeTruthy();
    expect(screen.getByText(`${lt.exportCopy.tables.log_entries} (log_entries)`)).toBeTruthy();
    expect(screen.getByText('14')).toBeTruthy();
    expect(screen.getByText(lt.exportCopy.total(28))).toBeTruthy();
    expect(screen.queryByText(lt.exportCopy.emptyAccount)).toBeNull();
  });

  it('a double tap makes ONE export (the button is off while it works, and a second press is ignored)', async () => {
    let done: (f: CopyFile) => void = () => {};
    const build = jest.fn(() => new Promise<CopyFile>((r) => { done = r; }));
    await render(<AccountProvider apis={apis(build)}><ExportCard download={jest.fn(() => true)} /></AccountProvider>);
    await fireEvent.press(button());
    await fireEvent.press(button());
    expect(build).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: lt.exportCopy.button }).props.accessibilityState?.disabled ?? screen.getByRole('button', { name: lt.exportCopy.button }).props['aria-disabled']).toBeTruthy();
    await act(async () => { done(file()); await jest.advanceTimersByTimeAsync(0); });
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('shows the progress while it waits', async () => {
    let step: (p: { done: number; total: number }) => void = () => {};
    const build = jest.fn((onProgress?: (p: { done: number; total: number }) => void) => { step = onProgress!; return new Promise<CopyFile>(() => {}); });
    await render(<AccountProvider apis={apis(build)}><ExportCard download={jest.fn()} /></AccountProvider>);
    await fireEvent.press(button());
    expect(screen.getByLabelText(lt.states.loading)).toBeTruthy();
    await act(async () => step({ done: 3, total: 10 }));
    expect(screen.getByText(lt.exportCopy.working(3, 10))).toBeTruthy();
  });

  it('an empty account: the file is still made, and the screen says there is nothing in it yet', async () => {
    const download = jest.fn(() => true);
    await render(<AccountProvider apis={apis(jest.fn().mockResolvedValue(file()))}><ExportCard download={download} /></AccountProvider>);
    await fireEvent.press(button());
    await settle();
    expect(download).toHaveBeenCalledTimes(1);
    expect(screen.getByText(lt.exportCopy.emptyAccount)).toBeTruthy();
    expect(screen.getByText(lt.exportCopy.total(0))).toBeTruthy();
  });

  it('a failure: a plain message, NO file handed over, then "Bandyti dar kartą" works', async () => {
    const download = jest.fn(() => true);
    const build = jest.fn().mockRejectedValueOnce(new ExportError('offline')).mockResolvedValueOnce(file({ foods: 2 }));
    await render(<AccountProvider apis={apis(build)}><ExportCard download={download} /></AccountProvider>);
    await fireEvent.press(button());
    await settle();
    expect(screen.getByText(new RegExp(lt.exportCopy.errOffline))).toBeTruthy();
    expect(download).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: lt.exportCopy.retry }));
    await settle();
    expect(download).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(new RegExp(lt.exportCopy.errOffline))).toBeNull();
    expect(screen.getByText(lt.exportCopy.total(2))).toBeTruthy();
  });

  it.each([['auth', lt.exportCopy.errAuth], ['failed', lt.exportCopy.errFailed]] as const)('error kind %s has its own message', async (kind, text) => {
    await render(<AccountProvider apis={apis(jest.fn().mockRejectedValue(new ExportError(kind)))}><ExportCard download={jest.fn()} /></AccountProvider>);
    await fireEvent.press(button());
    await settle();
    expect(screen.getByText(new RegExp(text))).toBeTruthy();
  });

  it('data was read but the browser refused the download: says so, not "done"', async () => {
    await render(<AccountProvider apis={apis(jest.fn().mockResolvedValue(file({ foods: 1 })))}><ExportCard download={jest.fn(() => false)} /></AccountProvider>);
    await fireEvent.press(button());
    await settle();
    expect(screen.getByText(new RegExp(lt.exportCopy.errDownload))).toBeTruthy();
    expect(screen.queryByText(new RegExp('Atsisiųsta:'))).toBeNull();
  });

  it('outside the browser there is no button, only a plain note', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await render(<AccountProvider apis={apis(jest.fn())}><ExportCard download={jest.fn()} /></AccountProvider>);
    expect(screen.getByText(lt.exportCopy.webOnly)).toBeTruthy();
    expect(screen.queryByRole('button', { name: lt.exportCopy.button })).toBeNull();
  });

  it('the sketch build (no account) shows nothing', async () => {
    await render(<AccountProvider apis={null}><ExportCard download={jest.fn()} /></AccountProvider>);
    expect(screen.queryByText(lt.exportCopy.title)).toBeNull();
  });
});
