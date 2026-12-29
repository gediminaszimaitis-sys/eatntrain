import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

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
    expect(imports.length).toBeGreaterThanOrEqual(23);
    expect(imports.every((i) => /^lucide-react-native\/icons\/[a-z0-9-]+$/.test(i))).toBe(true);
  });
});

describe('no colour literals outside src/theme (the new design files)', () => {
  // UI.1 PR 1 checks the new files; PR 2 widens this to every file of src/ and app/ (docs/UZDUOTYS.md).
  const NEW = [
    ...files(join(ROOT, 'src/components/ui')),
    ...files(join(ROOT, 'src/features/design')),
    join(ROOT, 'src/components/icon.tsx'),
    join(ROOT, 'src/theme/font-gate.tsx'),
    join(ROOT, 'app/dizainas.tsx'),
  ];
  it.each(NEW.map((f) => [rel(f), f] as const))('%s', (_n, f) => {
    const code = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(code.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g)).toBeNull();
  });
  it('src/theme is the only place with colours: tokens.ts has them, the others do not', () => {
    for (const f of ['shapes.ts', 'typography.ts', 'fonts.ts', 'contrast.ts', 'pairs.ts', 'theme-override.tsx', 'use-font-gate.tsx']) {
      expect(readFileSync(join(ROOT, 'src/theme', f), 'utf8').replace(/\/\/.*$/gm, '')).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    }
  });
});

describe('text in the new UI files always has a colour', () => {
  // A react-native <Text> without a colour is black in the dark theme (black on black): /dizainas "Šriftai" had that. Only
  // src/components/ui/text.tsx (it sets the colour itself) is exempt; any other new file that renders a react-native Text
  // must put a `color:` in its style right there.
  const NEW = [
    ...files(join(ROOT, 'src/components/ui')),
    ...files(join(ROOT, 'src/features/design')),
    join(ROOT, 'src/components/icon.tsx'),
    join(ROOT, 'src/theme/font-gate.tsx'),
    join(ROOT, 'app/dizainas.tsx'),
  ].filter((f) => !f.endsWith('components/ui/text.tsx'));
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
