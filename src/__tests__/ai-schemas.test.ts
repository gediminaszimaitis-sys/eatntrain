/** @jest-environment node */
// Every JSON schema we send to the AI must follow the rules of the AI service's structured outputs, or the service answers
// HTTP 400 to EVERY request (this happened: a nullable enum written as a type list + enum). The fake AI of the other tests
// cannot catch that, so the rules are checked here, on the schemas themselves.
// Rules: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules
// Limits on Claude 5.5 and earlier: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/earlier-models
import { readFileSync } from 'node:fs';

import { AI_SCHEMAS } from '../../supabase/functions/photo-log/schemas.ts';

type Schema = Record<string, unknown>;
const ALLOWED = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const', 'anyOf', 'minItems', 'description', 'title']);
const STRUCTURAL = ['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const', 'minItems'];
const TYPES = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null'];
const isObj = (v: unknown): v is Schema => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Returns what is wrong with a schema (empty list = fine) and counts union parameters / optional parameters. */
export function checkSchema(root: unknown): { violations: string[]; unions: number; optional: number } {
  const violations: string[] = [];
  let unions = 0;
  let optional = 0;
  const walk = (s: unknown, path: string): void => {
    if (!isObj(s)) { violations.push(`${path}: a schema must be an object`); return; }
    for (const k of Object.keys(s)) if (!ALLOWED.has(k)) violations.push(`${path}: keyword "${k}" is not allowed (oneOf/not/allOf/$ref/$defs/numeric limits/nullable/x-* ...)`);
    if ('anyOf' in s) {
      unions++;
      for (const k of STRUCTURAL) if (k in s) violations.push(`${path}: "anyOf" together with "${k}" in the same object`);
      if (!Array.isArray(s.anyOf) || s.anyOf.length < 2) violations.push(`${path}: anyOf needs at least two branches`);
      else s.anyOf.forEach((b, i) => walk(b, `${path}.anyOf[${i}]`));
    }
    if (Array.isArray(s.type)) {
      unions++;
      if ('enum' in s || 'const' in s) violations.push(`${path}: a "type" list together with "enum"/"const" (make it an anyOf of the enum and {type: null})`);
      if (s.type.some((t) => !TYPES.includes(t as string))) violations.push(`${path}: unknown type in the list`);
    } else if ('type' in s && !TYPES.includes(s.type as string)) violations.push(`${path}: unknown type`);
    if ('enum' in s) {
      if (!Array.isArray(s.enum) || s.enum.length === 0) violations.push(`${path}: enum must be a non-empty list`);
      else if (s.enum.some((v) => v !== null && !['string', 'number', 'boolean'].includes(typeof v))) violations.push(`${path}: enum values must be strings, numbers, booleans or null`);
    }
    if ('minItems' in s && s.minItems !== 0 && s.minItems !== 1) violations.push(`${path}: minItems only 0 or 1`);
    const isObject = s.type === 'object' || 'properties' in s;
    if (isObject) {
      if (s.additionalProperties !== false) violations.push(`${path}: object needs additionalProperties: false`);
      const props = isObj(s.properties) ? Object.keys(s.properties) : [];
      const req = Array.isArray(s.required) ? (s.required as string[]) : [];
      for (const p of props) if (!req.includes(p)) { optional++; violations.push(`${path}: property "${p}" is not in required (no optional parameters)`); }
      for (const r of req) if (!props.includes(r)) violations.push(`${path}: required "${r}" is not a property`);
      if (isObj(s.properties)) for (const [k, v] of Object.entries(s.properties)) walk(v, `${path}.${k}`);
    } else if ('additionalProperties' in s || 'required' in s) violations.push(`${path}: additionalProperties/required on a non-object`);
    if (s.type === 'array') {
      if (!('items' in s)) violations.push(`${path}: array needs items`);
      else walk(s.items, `${path}[]`);
    } else if ('items' in s) violations.push(`${path}: items on a non-array`);
  };
  walk(root, '$');
  return { violations, unions, optional };
}

describe('the schemas sent to the AI follow the rules of structured outputs', () => {
  for (const [name, schema] of Object.entries(AI_SCHEMAS)) {
    it(`${name}: no rule is broken, at most 16 union parameters and 24 optional ones`, () => {
      const r = checkSchema(schema);
      expect(r.violations).toEqual([]);
      expect(r.unions).toBeLessThanOrEqual(16);
      expect(r.optional).toBeLessThanOrEqual(24);
      expect(JSON.parse(JSON.stringify(schema))).toEqual(schema); // plain JSON
    });
  }

  it('union counts (a request sends one schema)', () => {
    const counts = Object.fromEntries(Object.entries(AI_SCHEMAS).map(([n, s]) => [n, checkSchema(s).unions]));
    expect(counts).toEqual({ answer: 3, text_answer: 5, label: 0 });
  });

  it('the meal of a text is a nullable enum written as anyOf (not a type list with enum)', () => {
    const meal = (AI_SCHEMAS.text_answer.properties.items.items.properties as Schema).meal;
    expect(meal).toEqual({ anyOf: [{ type: 'string', enum: ['pusryciai', 'pietus', 'vakariene', 'uzkandziai'] }, { type: 'null' }] });
  });

  it('catches the OLD mistake: a type list together with an enum that holds null', () => {
    const old = {
      type: 'object',
      additionalProperties: false,
      required: ['meal'],
      properties: { meal: { type: ['string', 'null'], enum: ['pusryciai', 'pietus', 'vakariene', 'uzkandziai', null] } },
    };
    const r = checkSchema(old);
    expect(r.violations.join('\n')).toMatch(/"type" list together with "enum"/);
  });

  it('catches the other rule breaks', () => {
    const wrap = (p: unknown) => ({ type: 'object', additionalProperties: false, required: ['x'], properties: { x: p } });
    const bad: [string, unknown, RegExp][] = [
      ['anyOf with type', { type: 'string', anyOf: [{ type: 'string' }, { type: 'null' }] }, /"anyOf" together with "type"/],
      ['oneOf', { oneOf: [{ type: 'string' }, { type: 'null' }] }, /"oneOf" is not allowed/],
      ['not', { not: { type: 'null' } }, /"not" is not allowed/],
      ['allOf', { allOf: [{ type: 'string' }] }, /"allOf" is not allowed/],
      ['$ref', { $ref: '#/$defs/a' }, /"\$ref" is not allowed/],
      ['numeric limit', { type: 'number', minimum: 0 }, /"minimum" is not allowed/],
      ['nullable', { type: 'string', nullable: true }, /"nullable" is not allowed/],
      ['x- keyword', { type: 'string', 'x-note': 1 }, /"x-note" is not allowed/],
      ['object enum value', { type: 'string', enum: [{ a: 1 }] }, /enum values/],
      ['minItems 2', { type: 'array', items: { type: 'string' }, minItems: 2 }, /minItems/],
      ['open object', { type: 'object', required: [], properties: {} }, /additionalProperties: false/],
      ['optional property', { type: 'object', additionalProperties: false, required: [], properties: { y: { type: 'string' } } }, /not in required/],
    ];
    for (const [label, p, re] of bad) expect([label, checkSchema(wrap(p)).violations.join('\n')]).toEqual([label, expect.stringMatching(re)]);
    expect(checkSchema({ ...wrap({ type: 'string' }), $defs: {} }).violations.join()).toMatch(/"\$defs" is not allowed/);
    expect(checkSchema(wrap({ type: ['string', 'null'] })).violations).toEqual([]); // a plain nullable type is fine
  });

  it('too many union parameters or optional parameters is caught', () => {
    const props = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`p${i}`, { type: ['string', 'null'] }]));
    const r = checkSchema({ type: 'object', additionalProperties: false, required: Object.keys(props), properties: props });
    expect(r.violations).toEqual([]);
    expect(r.unions).toBe(17); // the test above fails for a schema like this: unions <= 16
  });

  it('anthropic.ts can only use a schema from the list: it names it, and holds no schema of its own', () => {
    const src = readFileSync('supabase/functions/photo-log/anthropic.ts', 'utf8');
    const used = [...src.matchAll(/schema: '([a-z_]+)'/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThanOrEqual(3);
    for (const n of used) expect(Object.keys(AI_SCHEMAS)).toContain(n);
    expect(new Set(used)).toEqual(new Set(Object.keys(AI_SCHEMAS))); // and every registered schema is really used
    expect(src).not.toMatch(/_SCHEMA\b/); // no schema constant imported around the list
    expect(src).toMatch(/AI_SCHEMAS\[input\.schema\]/);
    expect(src.match(/json_schema/g)).toHaveLength(1); // the only place a schema is sent
    // no other function sends a schema to the AI
    const other = ['dish', 'refine'].flatMap((n) => { try { return [readFileSync(`supabase/functions/photo-log/${n}.ts`, 'utf8')]; } catch { return []; } });
    for (const o of other) expect(o).not.toMatch(/json_schema|output_config/);
  });
});
