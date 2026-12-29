import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { MIN_FONT } from '@/theme/layout';
import { MIN_TEXT, TYPE } from '@/theme/typography';

it('has no text variant smaller than 12 px', () => {
  for (const v of Object.values(TYPE)) expect(v.size).toBeGreaterThanOrEqual(MIN_FONT);
  expect(MIN_TEXT).toBe(MIN_FONT);
});

it('only the names of the type scale are used: no old variant (title, strong, caption, captionStrong) and no old tone (danger, warning)', () => {
  const root = join(__dirname, '../..');
  const files = (dir: string, out: string[] = []): string[] => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) files(p, out);
      else if (/\.tsx$/.test(n)) out.push(p);
    }
    return out;
  };
  const bad = [...files(join(root, 'src')), ...files(join(root, 'app'))]
    .filter((f) => !f.includes('__tests__'))
    .filter((f) => /variant=(["{][^>]*?)['"](title|strong|caption|captionStrong)['"]|tone=(["{][^>]*?)['"](danger|warning)['"]/.test(readFileSync(f, 'utf8')))
    .map((f) => f.slice(root.length + 1));
  expect(bad).toEqual([]);
});
