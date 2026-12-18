// The only file that talks to the AI company. Called with the key from the function's secrets.
import Anthropic from '@anthropic-ai/sdk';

import { ANSWER_SCHEMA } from './answer.ts';
import { AiError } from './handler.ts';
import { noteBlock, systemBlocks } from './prompt.ts';
import type { Config } from './config.ts';

export function makeRecognize(cfg: Config, apiKey: string) {
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: cfg.aiTimeoutMs });
  return async (input: { imageBase64: string; mediaType: string; note: string | null; catalogText: string; signal: AbortSignal }) => {
    let res;
    try {
      res = await client.messages.create(
        {
          model: cfg.model,
          max_tokens: 4000,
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
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AiError('bad_key');
      if (e instanceof Anthropic.RateLimitError) throw new AiError('busy');
      if (e instanceof Anthropic.APIConnectionTimeoutError || (e instanceof Error && e.name === 'AbortError')) throw new AiError('timeout');
      if (e instanceof Anthropic.APIError && (e.status === 402 || /credit|billing/i.test(e.message))) throw new AiError('no_credit');
      if (e instanceof Anthropic.APIError && e.status === 529) throw new AiError('busy');
      throw new AiError('failed');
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
