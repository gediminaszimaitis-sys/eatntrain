// The only file that talks to the AI company. Called with the key from the function's secrets.
import Anthropic from '@anthropic-ai/sdk';

import { AiError, type AiErrorDetail, type Refine } from './handler.ts';
import { LABEL_RULES } from './label.ts';
import { AI_SCHEMAS, type AiSchemaName } from './schemas.ts';
import { noteBlock, REFINE_RULES, refineBlock, systemBlocks, textBlock, textSystemBlocks } from './prompt.ts';
import type { Config } from './config.ts';

/** What kind of failure an error from the AI SDK is. Our own 60 s stop arrives as APIUserAbortError, not as a time out. */
/** `error.details.error_code` from the response body (a stable code; branch on it, never on the message). */
function errorCodeOf(e: InstanceType<typeof Anthropic.APIError>): string | null {
  const c = e.errorCode ?? (e.error as { error?: { details?: { error_code?: unknown } } } | undefined)?.error?.details?.error_code;
  return typeof c === 'string' ? c.slice(0, 80) : null;
}

/**
 * The start of the AI service's own error message (the API body's error.message, not the SDK's e.message), only when the
 * request itself was refused (400 / 413 / 422), so the cause is visible in the log at once (for example which schema rule
 * was broken). Such messages describe the request's FORMAT (schema, size, model), not its content. As a safety net the
 * message is cut to 200 characters and dropped entirely when it is over 2000 characters or holds a base64-looking run of
 * 100+ characters (it might then quote a photo). The user's text and photo are never added to the log by us.
 */
export function errorMessageOf(e: InstanceType<typeof Anthropic.APIError>): string | null {
  if (e.status !== 400 && e.status !== 413 && e.status !== 422) return null;
  const m = (e.error as { error?: { message?: unknown } } | undefined)?.error?.message;
  if (typeof m !== 'string' || m.length > 2000 || /[A-Za-z0-9+/=]{100,}/.test(m)) return null;
  const short = m.replace(/\s+/g, ' ').trim().slice(0, 200).trimEnd();
  return short || null;
}

/** The safe facts about an API error for the log: status, error type, request id, error code, (the message is added only for a rejected request, see errorMessageOf). */
function detailOf(e: unknown): AiErrorDetail | null {
  if (!(e instanceof Anthropic.APIError)) return null;
  const body = e.error as { error?: { type?: unknown } } | undefined;
  const type = body?.error?.type;
  return {
    ai_status: typeof e.status === 'number' ? e.status : null,
    ai_error_type: typeof type === 'string' ? type.slice(0, 60) : null,
    ai_request_id: typeof e.requestID === 'string' ? e.requestID.slice(0, 80) : null,
    ai_error_code: errorCodeOf(e),
    // only for 429: was there a retry-after header? A 429 without one may be a monthly usage-tier limit, not a short rush.
    ai_retry_after: e.status === 429 ? e.headers?.get?.('retry-after') != null : null,
    ai_error_message: null, // added only for a refused request, in classifyError
  };
}

/**
 * Money ran out: HTTP 402, the documented error type "billing_error", or - because the service also answers HTTP 400
 * "invalid_request_error" when the credit balance is empty or a workspace spend limit is reached - the typical wording.
 * The wording is only trusted on a 400 and only for these phrases, so an ordinary refused request stays "rejected".
 */
export function isOutOfMoney(e: InstanceType<typeof Anthropic.APIError>): boolean {
  if (e.status === 402) return true; // (429 enforced_spend_limit_reached is handled in classifyError by its error code)
  const type = (e.error as { error?: { type?: unknown } } | undefined)?.error?.type;
  if (type === 'billing_error') return true;
  const text = `${e.message} ${(e.error as { error?: { message?: unknown } } | undefined)?.error?.message ?? ''}`;
  if (/credit|billing/i.test(text)) return true;
  return e.status === 400 && /usage limit|spend(ing)? limit|insufficient (funds|balance)|plans? (&|and) billing/i.test(text);
}

export function classifyError(e: unknown, signal: AbortSignal): AiError {
  const d = detailOf(e);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new AiError('bad_key', null, d);
  // 429 with the code "enforced_spend_limit_reached" is money, not a rush (check the code, not the text; before the general 429)
  if (e instanceof Anthropic.APIError && e.status === 429 && errorCodeOf(e) === 'enforced_spend_limit_reached') return new AiError('no_credit', null, d);
  if (e instanceof Anthropic.RateLimitError) return new AiError('busy', null, d);
  if (e instanceof Anthropic.APIUserAbortError || e instanceof Anthropic.APIConnectionTimeoutError || signal.aborted || (e instanceof Error && e.name === 'AbortError')) return new AiError('timeout', null, d);
  if (e instanceof Anthropic.APIError && isOutOfMoney(e)) return new AiError('no_credit', null, d);
  if (e instanceof Anthropic.APIError && e.status === 529) return new AiError('busy', null, d);
  // 400 / 413 / 422: the request itself was refused. Sending the same photo again gives the same answer.
  if (e instanceof Anthropic.APIError && (e.status === 400 || e.status === 413 || e.status === 422)) return new AiError('rejected', null, d && { ...d, ai_error_message: errorMessageOf(e) });
  return new AiError('failed', null, d);
}

/** One AI call with a picture; the answer is JSON in the given schema. Shared by the meal photo and the label photo. */
function makeCall(cfg: Config, apiKey: string) {
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: cfg.aiTimeoutMs });
  return async (input: { system: { type: 'text'; text: string; cache_control?: { type: 'ephemeral' } }[]; schema: AiSchemaName; imageBase64?: string; mediaType?: string; text: string; signal: AbortSignal }) => {
    let res;
    try {
      res = await client.messages.create(
        {
          model: cfg.model,
          // thinking tokens count toward max_tokens; 16000 is the largest value that still works without streaming
          // (the SDK refuses a larger one) and leaves room for thinking plus a long answer (12 items are about 1500 tokens)
          max_tokens: 16000,
          system: input.system,
          output_config: { effort: cfg.effort, format: { type: 'json_schema', schema: AI_SCHEMAS[input.schema] as unknown as Record<string, unknown> } },
          messages: [
            {
              role: 'user',
              content: [
                // a meal described in words has no picture
                ...(input.imageBase64 ? [{ type: 'image' as const, source: { type: 'base64' as const, media_type: input.mediaType as 'image/jpeg' | 'image/png' | 'image/webp', data: input.imageBase64 } }] : []),
                { type: 'text' as const, text: input.text },
              ],
            },
          ],
        },
        { signal: input.signal },
      );
    } catch (e) {
      throw classifyError(e, input.signal);
    }
    const tokens = {
      input: res.usage.input_tokens,
      output: res.usage.output_tokens,
      cacheRead: res.usage.cache_read_input_tokens ?? 0,
      cacheWrite: res.usage.cache_creation_input_tokens ?? 0,
    };
    if (res.stop_reason === 'refusal') throw new AiError('refused', tokens);
    if (res.stop_reason === 'max_tokens') throw new AiError('bad_answer', tokens);
    const textBlock = res.content.find((b) => b.type === 'text');
    try {
      return { raw: JSON.parse(textBlock && 'text' in textBlock ? textBlock.text : ''), tokens };
    } catch {
      throw new AiError('bad_answer', tokens);
    }
  };
}

export function makeRecognize(cfg: Config, apiKey: string) {
  const call = makeCall(cfg, apiKey);
  return (input: { imageBase64: string; mediaType: string; note: string | null; catalogText: string; refine?: Refine; signal: AbortSignal }) =>
    call({
      // the correction rules come after the cached food list, so the cache is the same as for a first answer
      system: [...systemBlocks(input.catalogText), ...(input.refine ? [{ type: 'text' as const, text: REFINE_RULES }] : [])],
      schema: 'answer',
      imageBase64: input.imageBase64,
      mediaType: input.mediaType,
      text: input.refine ? `${noteBlock(input.note)}\n${refineBlock(input.refine.correction, input.refine.previous)}` : noteBlock(input.note),
      signal: input.signal,
    });
}

export function makeReadLabel(cfg: Config, apiKey: string) {
  const call = makeCall(cfg, apiKey);
  return (input: { imageBase64: string; mediaType: string; signal: AbortSignal }) =>
    call({ system: [{ type: 'text', text: LABEL_RULES }], schema: 'label', imageBase64: input.imageBase64, mediaType: input.mediaType, text: 'Return the label values for the photo.', signal: input.signal });
}

export function makeRecognizeText(cfg: Config, apiKey: string) {
  const call = makeCall(cfg, apiKey);
  return (input: { text: string; daysText: string; catalogText: string; refine?: Refine; signal: AbortSignal }) =>
    call({
      system: [...textSystemBlocks(input.catalogText, input.daysText), ...(input.refine ? [{ type: 'text' as const, text: REFINE_RULES }] : [])],
      schema: 'text_answer',
      text: input.refine ? `${textBlock(input.text)}\n${refineBlock(input.refine.correction, input.refine.previous)}` : textBlock(input.text),
      signal: input.signal,
    });
}
