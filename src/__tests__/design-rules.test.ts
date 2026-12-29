import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { HAIR, SPACE } from '@/theme/shapes';

const ROOT = join(__dirname, '../..');
function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}
const rel = (p: string) => p.slice(ROOT.length + 1);

describe('icons come one by one', () => {
  it('nothing imports the package root of lucide-react-native (it would pull in all icons)', () => {
    const bad = [...files(join(ROOT, 'src')), ...files(join(ROOT, 'app'))]
      .filter((f) => !f.includes('__tests__'))
      .filter((f) => /from\s+['"]lucide-react-native['"]/.test(readFileSync(f, 'utf8')) || /require\(\s*['"]lucide-react-native['"]\s*\)/.test(readFileSync(f, 'utf8')))
      .map(rel);
    expect(bad).toEqual([]);
  });
  it('every icon import is a single file under lucide-react-native/icons/', () => {
    const src = readFileSync(join(ROOT, 'src/components/icon.tsx'), 'utf8');
    const imports = [...src.matchAll(/from '(lucide-react-native[^']*)'/g)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThanOrEqual(40);
    expect(imports.every((i) => /^lucide-react-native\/icons\/[a-z0-9-]+$/.test(i))).toBe(true);
  });
});

// every source file of the app, except the tests and the theme folder (where the colours live)
const APP_FILES = [...files(join(ROOT, 'src')), ...files(join(ROOT, 'app'))].filter((f) => !f.includes('__tests__') && !f.includes('/src/theme/'));

describe('no colour literals outside src/theme (every file of src/ and app/)', () => {
  it.each(APP_FILES.map((f) => [rel(f), f] as const))('%s', (_n, f) => {
    const code = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(code.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g)).toBeNull();
  });
  it('src/theme is the only place with colours: tokens.ts has them, the others do not', () => {
    for (const f of ['shapes.ts', 'typography.ts', 'fonts.ts', 'contrast.ts', 'pairs.ts', 'theme-override.tsx', 'use-font-gate.tsx']) {
      expect(readFileSync(join(ROOT, 'src/theme', f), 'utf8').replace(/\/\/.*$/gm, '')).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    }
  });
});

describe('text always has a colour (every file of src/ and app/)', () => {
  // A react-native <Text> without a colour is black in the dark theme (black on black). Only src/components/text.tsx (it sets the colour
  // itself) is exempt; any other file of src/ and app/ that renders a react-native Text must put a `color:` in its style right there.
  const NEW = [...files(join(ROOT, 'src')), ...files(join(ROOT, 'app'))].filter((f) => !f.includes('__tests__') && !f.endsWith('components/text.tsx'));
  it.each(NEW.map((f) => [rel(f), f] as const))('%s', (_n, f) => {
    const code = readFileSync(f, 'utf8');
    const importsNativeText = /import\s*\{[^}]*\bText\b(\s+as\s+(\w+))?[^}]*\}\s*from\s*'react-native'/.exec(code);
    if (!importsNativeText) return;
    const name = importsNativeText[2] ?? 'Text';
    const tags = [...code.matchAll(new RegExp(`<${name}\\b`, 'g'))];
    for (const m of tags) {
      const until = code.indexOf('</' + name + '>', m.index!);
      const end = Math.min(until === -1 ? Infinity : until, (m.index ?? 0) + 600);
      expect(code.slice(m.index!, end)).toMatch(/\bcolor\s*:/);
    }
  });
});

describe('one set of components and one set of icons', () => {
  it('nothing imports the old icon package any more', () => {
    const bad = [...files(join(ROOT, 'src')), ...files(join(ROOT, 'app'))].filter((f) => !f.endsWith('design-rules.test.ts')).filter((f) => /@expo\/vector-icons/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(bad).toEqual([]);
    expect(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).dependencies['@expo/vector-icons']).toBeUndefined();
  });
  it('no second copy of a component: src/components/ui keeps only what has no old twin', () => {
    expect(readdirSync(join(ROOT, 'src/components/ui')).sort()).toEqual(['bottom-sheet.tsx', 'macro-bar.tsx', 'macro-chip.tsx', 'nutrition-table.tsx', 'progress-ring.tsx', 'ring-math.ts']);
  });
  it('spacing steps: 4/8/12/16/24/32 and HAIR (2)', () => {
    expect(Object.values(SPACE)).toEqual([4, 8, 12, 16, 24, 32]);
    expect(HAIR).toBe(2);
  });
});

describe('the old compatibility layer is gone', () => {
  it('colors.ts and use-theme.ts do not exist and nothing imports them', () => {
    expect(readdirSync(join(ROOT, 'src/theme'))).not.toEqual(expect.arrayContaining(['colors.ts']));
    expect(readdirSync(join(ROOT, 'src/theme'))).not.toEqual(expect.arrayContaining(['use-theme.ts']));
    const bad = [...files(join(ROOT, 'src')), ...files(join(ROOT, 'app'))]
      .filter((f) => !f.endsWith('design-rules.test.ts'))
      .filter((f) => /theme\/colors'|theme\/use-theme'|from '\.\/colors'|from '\.\/use-theme'|useTheme\b|palettes\b/.test(readFileSync(f, 'utf8')))
      .map(rel);
    expect(bad).toEqual([]);
  });
  it('the old colour names do not exist anywhere in the code (background, border, danger, warning, primarySoft, track)', () => {
    const bad = APP_FILES.filter((f) => /\bcolors\.(background|border|danger|warning|primarySoft|track)\b|\b(primarySoft|REMOVE in UI\.1)\b/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(bad).toEqual([]);
  });
});
