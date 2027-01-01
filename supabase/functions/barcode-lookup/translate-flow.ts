// One name translation from start to end: a place in the AI bookkeeping, the AI call, the bookkeeping result, the saved name.
// Any problem means "no translation": the caller then serves the original name and nothing is stored. Only counters are logged.
import { TranslateError, type Translated } from './anthropic.ts';
import type { Config } from './config.ts';
import { costUsd } from './cost.ts';
import { checkTranslated, translateRequestId, vilniusDate } from './translate.ts';

export type Reserve = { state: 'go' | 'running' | 'done' | 'expired' | 'day_limit' | 'month_limit'; response?: unknown };

export type TranslateDeps = {
  reserve: (userId: string, requestId: string, p: { dayLimit: number; monthLimit: number; model: string }) => Promise<Reserve>;
  finish: (userId: string, requestId: string, p: { tokens: { input: number; output: number }; costUsd: number | null; response: unknown; keepHours: number }) => Promise<void>;
  fail: (userId: string, requestId: string, p: { kind: string; tokens: { input: number; output: number } | null; costUsd: number | null }) => Promise<void>;
  call: (input: { name: string; brand: string | null }) => Promise<Translated>;
  /** Writes name_lt_auto and name_lt_auto_at (only these two columns) of one off_foods row. */
  saveName: (id: string, nameLt: string, atIso: string) => Promise<void>;
};

export type TranslateLog = { translate: string; translate_ms?: number; tokens_in?: number; tokens_out?: number };
export type TranslateResult = { nameLt: string | null; log: TranslateLog };

/** The states that are also a counter in the log, as the AI call's failure kinds. */
const LOG_OF: Record<string, string> = { timeout: 'timeout', spend_limit: 'spend_limit', bad_answer: 'bad_answer', failed: 'failed', bad_key: 'failed' };

async function run(t: TranslateDeps, cfg: Config, now: () => number, userId: string, row: { id: string; barcode: string; name: string; brand: string | null }): Promise<TranslateResult> {
  const requestId = await translateRequestId(userId, row.barcode, vilniusDate(now()));
  let slot: Awaited<ReturnType<TranslateDeps['reserve']>>;
  try {
    slot = await t.reserve(userId, requestId, { dayLimit: cfg.translateDayLimit, monthLimit: cfg.translateMonthLimit, model: cfg.translateModel });
  } catch {
    return { nameLt: null, log: { translate: 'failed' } };
  }
  const save = async (name: string): Promise<boolean> => {
    try {
      await t.saveName(row.id, name, new Date(now()).toISOString());
      return true;
    } catch {
      return false;
    }
  };
  if (slot.state === 'done') {
    // today's attempt already has its answer: used again, no new AI call and no new cost
    const saved = (slot.response as { name_lt?: unknown } | null)?.name_lt;
    const checked = checkTranslated(saved, row.name);
    if (!checked.ok) return { nameLt: null, log: { translate: 'bad_answer' } };
    return (await save(checked.name)) ? { nameLt: checked.name, log: { translate: checked.unchanged ? 'unchanged' : 'done' } } : { nameLt: null, log: { translate: 'failed' } };
  }
  if (slot.state === 'expired') return { nameLt: null, log: { translate: 'skipped_already' } };
  if (slot.state === 'running') return { nameLt: null, log: { translate: 'running' } };
  if (slot.state === 'day_limit' || slot.state === 'month_limit') return { nameLt: null, log: { translate: slot.state } };
  if (slot.state !== 'go') return { nameLt: null, log: { translate: 'failed' } };

  const giveUp = async (kind: string, tokens: { input: number; output: number } | null): Promise<TranslateResult> => {
    try {
      await t.fail(userId, requestId, { kind, tokens, costUsd: tokens ? costUsd(cfg.translateModel, tokens) : null });
    } catch {
      /* the row stays "reserved" and counts; nothing else to do */
    }
    return { nameLt: null, log: { translate: LOG_OF[kind] ?? 'failed', ...(tokens ? { tokens_in: tokens.input, tokens_out: tokens.output } : {}) } };
  };

  let answer: Translated;
  try {
    answer = await t.call({ name: row.name, brand: row.brand });
  } catch (e) {
    return giveUp(e instanceof TranslateError ? e.kind : 'failed', e instanceof TranslateError ? e.tokens : null);
  }
  const checked = checkTranslated(answer.raw, row.name);
  if (!checked.ok) return giveUp('bad_answer', answer.tokens);
  try {
    await t.finish(userId, requestId, { tokens: answer.tokens, costUsd: answer.costUsd, response: { name_lt: checked.name }, keepHours: cfg.translateKeepHours });
  } catch {
    /* the money is still counted (the row stays reserved); the name is still good */
  }
  const tokens = { tokens_in: answer.tokens.input, tokens_out: answer.tokens.output };
  if (!(await save(checked.name))) return { nameLt: null, log: { translate: 'failed', ...tokens } };
  return { nameLt: checked.name, log: { translate: checked.unchanged ? 'unchanged' : 'done', ...tokens } };
}

/** The Lithuanian name of a stored product, or null (serve the original). Never throws, never takes longer than the time limit + 1 s. */
export async function translateName(t: TranslateDeps | undefined, cfg: Config, now: () => number, userId: string, row: { id: string; barcode: string; name: string; brand: string | null }): Promise<TranslateResult> {
  if (!t || !cfg.hasKey) return { nameLt: null, log: { translate: 'skipped_no_key' } };
  const started = now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<TranslateResult>((resolve) => {
    timer = setTimeout(() => resolve({ nameLt: null, log: { translate: 'timeout' } }), cfg.translateTimeoutMs + 1000);
  });
  try {
    const r = await Promise.race([run(t, cfg, now, userId, row).catch((): TranslateResult => ({ nameLt: null, log: { translate: 'failed' } })), limit]);
    return { ...r, log: { ...r.log, translate_ms: now() - started } };
  } finally {
    clearTimeout(timer);
  }
}
