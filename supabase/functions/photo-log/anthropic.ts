// The only file that talks to the AI company. Called with the key from the function's secrets.
import Anthropic from '@anthropic-ai/sdk';

import { ANSWER_SCHEMA } from './answer.ts';
import { AiError } from './handler.ts';
import { noteBlock, systemBlocks } from './prompt.ts';
import type { Config } from './config.ts';

/** What kind of failure an error from the AI SDK is. Our own 60 s stop arrives as APIUserAbortError, not as a time out. */
export function classifyError(e: unknown, signal: AbortSignal): AiError {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new AiError('bad_key');
  if (e instanceof Anthropic.RateLimitError) return new AiError('busy');
  if (e instanceof Anthropic.APIUserAbortError || e instanceof Anthropic.APIConnectionTimeoutError || signal.aborted || (e instanceof Error && e.name === 'AbortError')) return new AiError('timeout');
  if (e instanceof Anthropic.APIError && (e.status === 402 || /credit|billing/i.test(e.message))) return new AiError('no_credit');
  if (e instanceof Anthropic.APIError && e.status === 529) return new AiError('busy');
  return new AiError('failed');
}

export function makeRecognize(cfg: Config, apiKey: string) {
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: cfg.aiTimeoutMs });
  return async (input: { imageBase64: string; mediaType: string; note: string | null; catalogText: string; signal: AbortSignal }) => {
    let res;
    try {
      res = await client.messages.create(
        {
          model: cfg.model,
          // thinking tokens count toward max_tokens; 16000 is the largest value that still works without streaming
          // (the SDK refuses a larger one) and leaves room for thinking plus a long answer (12 items are about 1500 tokens)
          max_tokens: 16000,
          system: systemBlocks(input.catalogText),
          output_config: { effort: cfg.effort, format: { type: 'json_schema', schema: ANSWER_SCHEMA as unknown as Record<string, unknown> } },
          messages: [
            {
              role: 'user',
              content: [
                { type: 'image', source: { type: 'base64', media_type: input.mediaType as 'image/jpeg' | 'image/png' | 'image/webp', data: input.imageBase64 } },
                { type: 'text', text: noteBlock(input.note) },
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
