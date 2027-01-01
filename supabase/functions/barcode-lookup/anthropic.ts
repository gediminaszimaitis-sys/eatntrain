// The only file of this function that talks to the AI company: one plain request (no SDK, no retry), stopped after translateTimeoutMs.
import { costUsd } from './cost.ts';
import type { Config } from './config.ts';
import { TRANSLATE_SYSTEM, TRANSLATE_TOOL, TOOL_NAME, translateUserText } from './translate.ts';

export type TranslateFailKind = 'timeout' | 'spend_limit' | 'failed' | 'bad_answer' | 'bad_key';
export class TranslateError extends Error {
  constructor(public kind: TranslateFailKind, public tokens: { input: number; output: number } | null = null) {
    super(kind);
  }
}
export type Translated = { raw: unknown; tokens: { input: number; output: number }; costUsd: number | null };
export type CallFetch = (url: string, init: RequestInit) => Promise<Response>;

const API_URL = 'https://api.anthropic.com/v1/messages';

/** Money ran out: 402, "billing_error", or 429 with the code "enforced_spend_limit_reached" (the code is checked, not the wording). */
function isSpend(status: number, body: unknown): boolean {
  const e = (body as { error?: { type?: unknown; details?: { error_code?: unknown } } } | null)?.error;
  return status === 402 || e?.type === 'billing_error' || (status === 429 && e?.details?.error_code === 'enforced_spend_limit_reached');
}

export function makeTranslateCall(cfg: Config, apiKey: string, doFetch: CallFetch = (u, i) => fetch(u, i)) {
  return async (input: { name: string; brand: string | null }): Promise<Translated> => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), cfg.translateTimeoutMs);
    let res: Response;
    try {
      res = await doFetch(API_URL, {
        method: 'POST',
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({
          model: cfg.translateModel,
          max_tokens: 300,
          system: TRANSLATE_SYSTEM,
          tools: [TRANSLATE_TOOL],
          tool_choice: { type: 'tool', name: TOOL_NAME },
          messages: [{ role: 'user', content: translateUserText(input.name, input.brand) }],
        }),
        signal: ctl.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      throw new TranslateError(ctl.signal.aborted || (e instanceof Error && e.name === 'AbortError') ? 'timeout' : 'failed');
    }
    try {
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      if (!res.ok) {
        if (isSpend(res.status, body)) throw new TranslateError('spend_limit');
        if (res.status === 401 || res.status === 403) throw new TranslateError('bad_key');
        throw new TranslateError('failed');
      }
      const b = body as { content?: { type?: string; name?: string; input?: unknown }[]; usage?: { input_tokens?: number; output_tokens?: number } } | null;
      const tokens = { input: Number(b?.usage?.input_tokens ?? 0) || 0, output: Number(b?.usage?.output_tokens ?? 0) || 0 };
      const use = b?.content?.find((c) => c.type === 'tool_use' && c.name === TOOL_NAME);
      const raw = (use?.input as { name_lt?: unknown } | undefined)?.name_lt;
      if (!use || typeof raw !== 'string') throw new TranslateError('bad_answer', tokens);
      return { raw, tokens, costUsd: costUsd(cfg.translateModel, tokens) };
    } catch (e) {
      if (e instanceof TranslateError) throw e;
      // the time ran out while the answer was being read
      throw new TranslateError(ctl.signal.aborted ? 'timeout' : 'failed');
    } finally {
      clearTimeout(timer);
    }
  };
}
