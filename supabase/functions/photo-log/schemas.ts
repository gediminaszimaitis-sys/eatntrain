// Every JSON schema sent to the AI (output_config.format) is registered here. anthropic.ts can only name a schema from this
// list, and a test checks every schema in it against the rules of the AI service (structured outputs), so a schema the
// service would refuse with HTTP 400 cannot reach production unnoticed.
import { ANSWER_SCHEMA, TEXT_ANSWER_SCHEMA } from './answer.ts';
import { LABEL_SCHEMA } from './label.ts';

export const AI_SCHEMAS = {
  answer: ANSWER_SCHEMA,
  text_answer: TEXT_ANSWER_SCHEMA,
  label: LABEL_SCHEMA,
} as const;

export type AiSchemaName = keyof typeof AI_SCHEMAS;
