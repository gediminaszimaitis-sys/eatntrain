import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { lt } from '@/i18n/lt';

it('has no empty UI strings', () => {
  const walk = (v: unknown): string[] =>
    typeof v === 'string' ? [v] : Object.values(v as object).flatMap(walk);
  for (const s of walk(lt)) expect(s.trim().length).toBeGreaterThan(0);
});

describe('no typed signs in front of messages (the icon is the only sign)', () => {
  it('no string of lt.ts starts with ✓ ⚠ → ✕ ✔ or ✗', () => {
    const bad: string[] = [];
    const walk = (v: unknown, path: string) => {
      if (typeof v === 'string') {
        if (/^\s*[✓⚠→✕✔✗]/.test(v)) bad.push(`${path}: ${v.slice(0, 40)}`);
      } else if (typeof v === 'function') {
        // functions return strings: call with harmless arguments and check the start of the result
        try {
          const r = (v as (...a: unknown[]) => unknown)(1, 'x', 'y', 'z', 'w');
          if (typeof r === 'string' && /^\s*[✓⚠→✕✔✗]/.test(r)) bad.push(`${path}(): ${r.slice(0, 40)}`);
        } catch {
          // a function that needs other arguments: its start is a literal, which the source scan below covers
        }
      } else if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
      }
    };
    walk(lt, 'lt');
    expect(bad).toEqual([]);
  });
  it('the source of lt.ts has no literal that starts with one of them (also inside functions)', () => {
    const src = readFileSync(join(__dirname, '../i18n/lt.ts'), 'utf8');
    expect(src.match(/['"`]\s*[✓⚠→✕✔✗]/g)).toBeNull();
  });
});
