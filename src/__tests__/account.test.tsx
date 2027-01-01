import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { createUsageApi, UsageError } from '@/data/ai-usage';
import { createTargetsApi, TargetsError, type TargetsApi, type TargetsClient } from '@/data/targets';
import { summarizeUsage } from '@/domain/ai-usage';
import { parseTargetInput, toTarget, type Target } from '@/domain/targets';
import { lt } from '@/i18n/lt';
import { DayGoalCards, DayTargetNotice, unclearKcal } from '@/features/diary/day-goals';
import { AccountProvider } from '@/features/profile/account-context';
import { GoalsCard } from '@/features/profile/goals-card';
import { UsageCard } from '@/features/profile/usage-card';
import type { DayTotals, DiaryEntry } from '@/domain/diary';
import { resetTestWorld } from '@/test-utils/helpers';

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });

// ── a small fake of the targets table (the real one is tested against the local Supabase in supabase/tests/targets.test.mjs) ──
type Row = { id: string; user_id: string; valid_from: string; kcal: number | null; protein_g: number | null; fat_g: number | null; carbs_g: number | null; water_ml: number | null; reason: string | null };
function fakeClient(rows: Row[], opts: { failInsertOnce?: boolean } = {}) {
  const calls: string[] = [];
  let failOnce = opts.failInsertOnce ?? false;
  const query = (run: () => { data: unknown; error: { code?: string; message?: string } | null }) => {
    const q: Record<string, unknown> = {};
    const filters: ((r: Row) => boolean)[] = [];
    let order: { desc: boolean } | null = null;
    let lim = Infinity;
    q.eq = (c: string, v: string) => (filters.push((r) => String((r as Record<string, unknown>)[c]) === v), q);
    q.lte = (c: string, v: string) => (filters.push((r) => String((r as Record<string, unknown>)[c]) <= v), q);
    q.order = (_c: string, o?: { ascending: boolean }) => ((order = { desc: o?.ascending === false }), q);
    q.limit = (n: number) => ((lim = n), q);
    q.select = () => q;
    q.retry = () => q;
    q.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
      const res = run() as { data: Row[] | null; error: unknown };
      if (res.data && Array.isArray(res.data)) {
        let d = res.data.filter((r) => filters.every((f) => f(r)));
        if (order) d = [...d].sort((a, b) => (order!.desc ? b.valid_from.localeCompare(a.valid_from) : a.valid_from.localeCompare(b.valid_from)));
        res.data = d.slice(0, lim);
      }
      return Promise.resolve(res).then(ok, bad);
    };
    return q;
  };
  const client = {
    from: () => ({
      select: () => { calls.push('select'); return query(() => ({ data: rows, error: null })); },
      insert: (v: Record<string, unknown>) => {
        calls.push('insert');
        return query(() => {
          if (failOnce) {
            failOnce = false;
            // another tap made today's row at the same moment
            rows.push({ id: `r${rows.length + 1}`, user_id: 'u1', valid_from: v.valid_from as string, kcal: 1, protein_g: null, fat_g: null, carbs_g: null, water_ml: null, reason: 'x' });
            return { data: null, error: { code: '23505', message: 'duplicate' } };
          }
          const row = { id: `r${rows.length + 1}`, water_ml: null, fat_g: null, carbs_g: null, reason: null, ...v } as Row;
          rows.push(row);
          return { data: [row], error: null };
        });
      },
      update: (v: Record<string, unknown>) => {
        calls.push('update');
        let id = '';
        const q = query(() => {
          const r = rows.find((x) => x.id === id);
          if (!r) return { data: [], error: null };
          Object.assign(r, v);
          return { data: [r], error: null };
        });
        const eq = q.eq as (c: string, v: string) => unknown;
        q.eq = (c: string, val: string) => { if (c === 'id') id = val; return eq(c, val); };
        return q;
      },
    }),
  } as unknown as TargetsClient;
  return { client, calls };
}
const seed = (): Row[] => [{ id: 'r1', user_id: 'u1', valid_from: '2026-01-01', kcal: 2300, protein_g: 150, fat_g: 75, carbs_g: 250, water_ml: 2000, reason: 'Pradinis' }];

describe('parseTargetInput', () => {
  it('accepts whole kcal 500–10000 and protein up to 999 g, empty = no target, at least one needed', () => {
    expect(parseTargetInput('2100', '140,5')).toEqual({ ok: true, value: { kcal: 2100, proteinG: 140.5 } });
    expect(parseTargetInput('', '120')).toEqual({ ok: true, value: { kcal: null, proteinG: 120 } });
    expect(parseTargetInput('', '')).toMatchObject({ ok: false, problems: { none: true } });
    expect(parseTargetInput('499', '')).toMatchObject({ ok: false, problems: { kcal: 'range' } });
    expect(parseTargetInput('10001', '')).toMatchObject({ ok: false, problems: { kcal: 'range' } });
    expect(parseTargetInput('2000,5', '')).toMatchObject({ ok: false, problems: { kcal: 'whole' } });
    expect(parseTargetInput('2000', '0')).toMatchObject({ ok: false, problems: { protein: 'range' } });
    expect(parseTargetInput('2000', 'abc')).toMatchObject({ ok: false, problems: { protein: 'range' } });
  });
});

describe('the targets data code', () => {
  it('a new day: INSERT with the user id, fat/carbs/water carried over; the old day keeps its target', async () => {
    const rows = seed();
    const { client, calls } = fakeClient(rows);
    const api = createTargetsApi(client, async () => 'u1');
    const saved = await api.save({ kcal: 2100, proteinG: 140 }, '2026-12-22');
    expect(calls).toContain('insert');
    expect(saved).toMatchObject({ validFrom: '2026-12-22', kcal: 2100, proteinG: 140, fatG: 75, carbsG: 250, waterMl: 2000 });
    expect(rows.find((r) => r.valid_from === '2026-12-22')).toMatchObject({ user_id: 'u1', reason: 'ranka' });
    expect((await api.forDay('2026-12-21'))?.kcal).toBe(2300);
  });
  it('the same day again is an UPDATE (never an insert, never an error)', async () => {
    const rows = seed();
    const { client, calls } = fakeClient(rows);
    const api = createTargetsApi(client, async () => 'u1');
    await api.save({ kcal: 2100, proteinG: 140 }, '2026-12-22');
    calls.length = 0;
    const again = await api.save({ kcal: 2000, proteinG: null }, '2026-12-22');
    expect(calls).not.toContain('insert');
    expect(again).toMatchObject({ kcal: 2000, proteinG: null, fatG: 75 });
    expect(rows.filter((r) => r.valid_from === '2026-12-22')).toHaveLength(1);
  });
  it('a unique violation (a second tap won the race) falls back to updating that row', async () => {
    const rows = seed();
    const { client } = fakeClient(rows, { failInsertOnce: true });
    const api = createTargetsApi(client, async () => 'u1');
    const saved = await api.save({ kcal: 1900, proteinG: 130 }, '2026-12-22');
    expect(saved.kcal).toBe(1900);
    expect(rows.filter((r) => r.valid_from === '2026-12-22')).toHaveLength(1);
  });
  it('signed out: a clear "auth" error', async () => {
    const { client } = fakeClient(seed());
    await expect(createTargetsApi(client, async () => null).save({ kcal: 2000, proteinG: null }, '2026-12-22')).rejects.toMatchObject({ kind: 'auth' });
    expect(new TargetsError('offline').kind).toBe('offline');
  });
});

describe('the AI cost counter', () => {
  it('counts answered photos, and adds failed calls that cost something; unknown cost is not 0', () => {
    expect(summarizeUsage([
      { status: 'done', cost_usd: '0.012' }, { status: 'done', cost_usd: 0.02 }, { status: 'failed', cost_usd: 0.005 },
      { status: 'failed', cost_usd: 0 }, { status: 'failed', cost_usd: null }, { status: 'reserved', cost_usd: null }, { status: 'done', cost_usd: null },
    ])).toEqual({ photos: 3, translations: 0, failed: 3, costUsd: 0.037, failedCostUsd: 0.005, costUnknown: 1 });
    expect(summarizeUsage([])).toMatchObject({ photos: 0, failed: 0, costUsd: 0 });
  });
  it('translations are counted apart: not photos, their cost is in the shared total, a row without kind is a photo', () => {
    const u = summarizeUsage([
      { status: 'done', cost_usd: 0.01, kind: 'photo' }, { status: 'done', cost_usd: 0.02 }, { status: 'done', cost_usd: null, kind: null }, { status: 'done', cost_usd: 0.03, kind: 'text' },
      { status: 'done', cost_usd: '0.004', kind: 'translate' }, { status: 'done', cost_usd: 0.006, kind: 'translate' }, { status: 'failed', cost_usd: 0.001, kind: 'translate' }, { status: 'reserved', cost_usd: null, kind: 'translate' },
    ]);
    expect(u.photos).toBe(4); // photo, no kind, null kind, text
    expect(u.translations).toBe(2);
    expect(u.failed).toBe(1);
    expect(u.costUsd).toBeCloseTo(0.01 + 0.02 + 0.03 + 0.004 + 0.006 + 0.001, 10); // translations are in the shared money total
    expect(u.costUnknown).toBe(1);
  });
  it('the data code asks for kind too', async () => {
    const select = jest.fn(() => ({ eq: () => ({ retry: () => Promise.resolve({ data: [{ status: 'done', cost_usd: '0.01', kind: 'translate' }], error: null }) }) }));
    const client = { from: jest.fn(() => ({ select })) };
    expect(await createUsageApi(client as never).month('2026-12-01')).toMatchObject({ photos: 0, translations: 1, costUsd: 0.01 });
    expect(select).toHaveBeenCalledWith('status, cost_usd, kind');
  });
  it('the data code asks only for this month and turns errors into kinds', async () => {
    const run = jest.fn().mockResolvedValue({ data: [{ status: 'done', cost_usd: '0.01' }], error: null });
    const eq = jest.fn(() => ({ retry: () => run() }));
    const client = { from: jest.fn(() => ({ select: jest.fn(() => ({ eq })) })) };
    expect(await createUsageApi(client as never).month('2026-12-01')).toMatchObject({ photos: 1, costUsd: 0.01 });
    expect(eq).toHaveBeenCalledWith('month_start', '2026-12-01');
    run.mockResolvedValue({ data: null, error: { code: 'PGRST301', message: 'JWT expired' } });
    await expect(createUsageApi(client as never).month('2026-12-01')).rejects.toMatchObject({ kind: 'auth' });
    run.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(createUsageApi(client as never).month('2026-12-01')).rejects.toBeInstanceOf(UsageError);
  });
});

const totals = (over: Partial<Record<'kcal' | 'protein', { sum: number | null; known: number }>> & { entries?: number } = {}): DayTotals => {
  const entries = over.entries ?? 3;
  const s = (k: 'kcal' | 'protein', d: { sum: number | null; known: number }) => ({ ...(over[k] ?? d), total: entries });
  const none = { sum: null, known: 0, total: entries };
  return { entries, kcal: s('kcal', { sum: 1200, known: 3 }), protein: s('protein', { sum: 80, known: 3 }), fat: none, carbs: none, fiber: none, sugar: none, satFat: none, salt: none };
};
const entry = (over: Partial<DiaryEntry>): DiaryEntry => ({ id: 'x', confidence: 'verified', kcal: 100, ...over }) as DiaryEntry;
const TARGET: Target = { id: 't', validFrom: '2026-01-01', kcal: 2000, proteinG: 150, fatG: null, carbsG: null, waterMl: null };

describe('Diena: what is left', () => {
  beforeEach(() => resetTestWorld());
  it('says how much is left, and counts "Neaišku" kcal but shows how many they are', async () => {
    const entries = [entry({ confidence: 'unclear', kcal: 350 }), entry({ id: 'y', kcal: 850 })];
    await render(<DayGoalCards target={TARGET} totals={totals()} entries={entries} />);
    expect(screen.getByText(`${lt.day.left} 800 kcal`.replace(' kcal', ''), { exact: false })).toBeTruthy();
    expect(screen.getByText(/Į sumą įskaityta „Neaišku“: 350.*1 įrašas/)).toBeTruthy();
    expect(unclearKcal(entries)).toEqual({ kcal: 350, count: 1 });
  });
  it('an incomplete day (entries without kcal or protein) says so, and over the target is words, not a negative number', async () => {
    await render(<DayGoalCards target={TARGET} totals={totals({ entries: 4, kcal: { sum: 2100, known: 3 }, protein: { sum: 10, known: 2 } })} entries={[]} />);
    expect(screen.getByText(/Viršyta/)).toBeTruthy();
    expect(screen.getByText(/Skaičius nepilnas: 1 iš 4 įrašų kalorijų neturi/)).toBeTruthy();
    expect(screen.getByText(/Skaičius nepilnas: 2 iš 4 įrašų baltymų neturi/)).toBeTruthy();
  });
  it('no target: a plain note and a way to set it; error: a message with "Bandyti dar kartą"', async () => {
    const { rerender } = await render(<DayTargetNotice target={{ kind: 'ready', data: null }} onRetry={jest.fn()} />);
    expect(screen.getByText(lt.goals.unsetTitle)).toBeTruthy();
    expect(screen.getByRole('button', { name: lt.goals.unsetAction })).toBeTruthy();
    const retry = jest.fn();
    await rerender(<DayTargetNotice target={{ kind: 'error', reason: 'failed' }} onRetry={retry} />);
    await fireEvent.press(screen.getByRole('button', { name: lt.states.retry }));
    expect(retry).toHaveBeenCalled();
  });
});

describe('Profilis cards', () => {
  beforeEach(() => {
    resetTestWorld();
    jest.useFakeTimers({ now: new Date('2026-12-22T10:00:00Z') });
  });
  afterEach(() => jest.useRealTimers());

  const apis = (targets: Partial<TargetsApi> = {}, month = jest.fn().mockResolvedValue({ photos: 4, failed: 1, costUsd: 0.087, failedCostUsd: 0.007, costUnknown: 0 })) => ({
    targets: { forDay: jest.fn().mockResolvedValue(toTarget({ id: 't', valid_from: '2026-01-01', kcal: 2300, protein_g: 150, fat_g: null, carbs_g: null, water_ml: null })), save: jest.fn(), ...targets } as TargetsApi,
    usage: { month },
    export: { build: jest.fn() },
    goals: { load: jest.fn(), saveProfile: jest.fn(), saveWeight: jest.fn() },
    measurements: { list: jest.fn(), log: jest.fn(), setDeleted: jest.fn() }, healthKeys: { address: '', active: jest.fn(), create: jest.fn(), revoke: jest.fn() },
  });

  it('shows the current target, validates, and two quick taps make ONE save', async () => {
    let done: (t: Target) => void = () => {};
    const save = jest.fn(() => new Promise<Target>((r) => { done = r; }));
    await render(<AccountProvider apis={apis({ save })}><GoalsCard /></AccountProvider>);
    await settle();
    expect(screen.getByLabelText(lt.goals.kcalLabel).props.value).toBe('2300');
    await fireEvent.changeText(screen.getByLabelText(lt.goals.kcalLabel), '100');
    await fireEvent.press(screen.getByRole('button', { name: lt.goals.save }));
    expect(screen.getByText(new RegExp(lt.goals.errKcalRange))).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(lt.goals.kcalLabel), '2100');
    const button = screen.getByRole('button', { name: lt.goals.save });
    await fireEvent.press(button);
    await fireEvent.press(button);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ kcal: 2100, proteinG: 150 }, '2026-12-22');
    await act(async () => { done({ id: 't2', validFrom: '2026-12-22', kcal: 2100, proteinG: 150, fatG: null, carbsG: null, waterMl: null }); await jest.advanceTimersByTimeAsync(0); });
    expect(screen.getByText(new RegExp(lt.goals.saved))).toBeTruthy();
  });

  it('a failed save says so and keeps what was typed', async () => {
    const save = jest.fn().mockRejectedValue(new TargetsError('offline'));
    await render(<AccountProvider apis={apis({ save })}><GoalsCard /></AccountProvider>);
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: lt.goals.save }));
    await settle();
    expect(screen.getByText(new RegExp(lt.goals.saveOffline))).toBeTruthy();
    expect(screen.getByLabelText(lt.goals.kcalLabel).props.value).toBe('2300');
  });

  it('the cost card: photos, dollars, failed calls included; loading and error states', async () => {
    const month = jest.fn().mockResolvedValue({ photos: 4, failed: 1, costUsd: 0.087, failedCostUsd: 0.007, costUnknown: 0 });
    await render(<AccountProvider apis={apis({}, month)}><UsageCard /></AccountProvider>);
    await settle();
    expect(screen.getByText('Nuotraukų: 4')).toBeTruthy();
    expect(screen.getByText('Kaina: $0,087')).toBeTruthy();
    expect(screen.getByText(/Nepavykę kvietimai: 1, kainavo \$0,007/)).toBeTruthy();
    expect(month).toHaveBeenCalledWith('2026-12-01');
  });
  it('the cost card: translations have their own line (the photo count does not include them), none = no line', async () => {
    const month = jest.fn().mockResolvedValue({ photos: 4, translations: 7, failed: 0, costUsd: 0.09, failedCostUsd: 0, costUnknown: 0 });
    await render(<AccountProvider apis={apis({}, month)}><UsageCard /></AccountProvider>);
    await settle();
    expect(screen.getByText('Nuotraukų: 4')).toBeTruthy();
    expect(screen.getByText('Vertimai: 7')).toBeTruthy();
    expect(screen.getByText(lt.aiUsage.translationsHint)).toBeTruthy();
    expect(screen.getByText('Kaina: $0,090')).toBeTruthy();
  });
  it('the cost card: no translations, no translations line (the cost stays)', async () => {
    await render(<AccountProvider apis={apis({}, jest.fn().mockResolvedValue({ photos: 2, translations: 0, failed: 0, costUsd: 0.05, failedCostUsd: 0, costUnknown: 0 }))}><UsageCard /></AccountProvider>);
    await settle();
    expect(screen.queryByText(/Vertimai:/)).toBeNull();
    expect(screen.getByText('Kaina: $0,050')).toBeTruthy();
  });
  it('the cost card: only translations this month is not "no photos yet"', async () => {
    const month = jest.fn().mockResolvedValue({ photos: 0, translations: 3, failed: 0, costUsd: 0.01, failedCostUsd: 0, costUnknown: 0 });
    await render(<AccountProvider apis={apis({}, month)}><UsageCard /></AccountProvider>);
    await settle();
    expect(screen.queryByText(lt.aiUsage.none)).toBeNull();
    expect(screen.getByText('Vertimai: 3')).toBeTruthy();
  });
  it('the cost card shows a loading state while it waits', async () => {
    await render(<AccountProvider apis={apis({}, jest.fn(() => new Promise(() => {})))}><UsageCard /></AccountProvider>);
    expect(screen.getByLabelText(lt.states.loading)).toBeTruthy();
  });
  it('the cost card: nothing yet, and an error with retry', async () => {
    const month = jest.fn().mockResolvedValueOnce({ photos: 0, failed: 0, costUsd: 0, failedCostUsd: 0, costUnknown: 0 });
    const { unmount } = await render(<AccountProvider apis={apis({}, month)}><UsageCard /></AccountProvider>);
    await settle();
    expect(screen.getByText(lt.aiUsage.none)).toBeTruthy();
    unmount();
    const bad = jest.fn().mockRejectedValue(new UsageError('failed'));
    await render(<AccountProvider apis={apis({}, bad)}><UsageCard /></AccountProvider>);
    await settle();
    expect(screen.getByRole('button', { name: lt.states.retry })).toBeTruthy();
  });
});
