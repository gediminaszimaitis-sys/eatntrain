import { contrastRatio } from '@/theme/contrast';
import { contrastPairs, pairRatio } from '@/theme/pairs';
import { tokens } from '@/theme/tokens';

describe('WCAG helper', () => {
  it('black on white is 21 : 1, a colour on itself is 1 : 1', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#C8F031', '#C8F031')).toBeCloseTo(1, 5);
  });
  it('is symmetric', () => {
    expect(contrastRatio('#111312', '#C8F031')).toBeCloseTo(contrastRatio('#C8F031', '#111312'), 8);
  });
});

describe.each(['light', 'dark'] as const)('%s theme: every colour pair reaches its contrast', (name) => {
  const t = tokens[name];
  const pairs = contrastPairs(t);

  it.each(pairs.map((p) => [p.label, p] as const))('%s', (_label, p) => {
    expect(pairRatio(p)).toBeGreaterThanOrEqual(p.min);
  });

  it('the list covers what the owner asked for', () => {
    const labels = pairs.map((p) => p.label);
    for (const need of [
      'text / bg', 'text / surface', 'text / accentSoft', 'textMuted / bg', 'textMuted / surface', 'textMuted / accentSoft',
      'onPrimary / primary', 'onAccent / accent', 'primary / bg', 'primary / surface',
      'protein text / surface', 'fat text / bg', 'carbs text / surface',
      'verified / its background', 'estimated / its background', 'unclear / its background', 'error / its background',
      'verified / surface', 'error / bg',
      'lineStrong / bg', 'lineStrong / surface', 'lineStrong / accentSoft',
      'protein fill / surface', 'fat fill / bg', 'carbs fill / surface',
      'ring line (primary) / bg', 'ring line (primary) / surface', 'ring line (primary) / line track',
    ]) {
      expect(labels).toContain(need);
    }
    expect(pairs.filter((p) => p.kind === 'text').every((p) => p.min === 4.5)).toBe(true);
    expect(pairs.filter((p) => p.kind === 'graphic').every((p) => p.min === 3)).toBe(true);
  });
});

describe('the owner colours', () => {
  it('are the agreed ones (the two adjusted ones are named in docs/BRANDBOOK.md)', () => {
    const l = tokens.light.color;
    expect([l.primary, l.accent, l.bg, l.surface, l.text, l.textMuted, l.line, l.accentSoft]).toEqual(['#111312', '#C8F031', '#F2F3F0', '#FFFFFF', '#0E100F', '#555B57', '#DADDD7', '#ECF8C8']);
    const d = tokens.dark.color;
    expect([d.primary, d.onPrimary, d.accent, d.bg, d.surface, d.text, d.textMuted, d.line]).toEqual(['#C8F031', '#111312', '#C8F031', '#0B0C0B', '#161816', '#F2F4F0', '#9BA19C', '#2A2D2A']);
    expect(tokens.light.macro.protein).toEqual({ fill: '#1F5BFF', text: '#1747CC' });
    expect(tokens.light.macro.fat).toEqual({ fill: '#E06A00', text: '#A44A00' });
    expect(tokens.dark.macro.carbs.fill).toBe('#2FD3B5');
    expect(tokens.dark.state.verified).toEqual({ text: '#B5E65A', bg: '#1F2B0E' });
    expect(tokens.dark.state.estimated).toEqual({ text: '#9DB8FF', bg: '#17224A' });
    expect(tokens.dark.state.unclear).toEqual({ text: '#FFC05A', bg: '#3A2A0A' });
    expect(tokens.dark.state.error).toEqual({ text: '#FF8A80', bg: '#3A1414' });
  });
  it('the lime is never used as text colour on a light surface: no text token equals the accent in the light theme', () => {
    const l = tokens.light;
    const textColours = [l.color.text, l.color.textMuted, l.color.primary, l.macro.protein.text, l.macro.fat.text, l.macro.carbs.text, l.state.verified.text, l.state.estimated.text, l.state.unclear.text, l.state.error.text];
    expect(textColours).not.toContain(l.color.accent);
  });
});

describe.each(['light', 'dark'] as const)('%s theme: a disabled button', (name) => {
  const c = tokens[name].color;
  it('has letters of at least 4.5 : 1 on its own grey fill, and the fill is not the lime of the active button', () => {
    expect(contrastRatio(c.textMuted, c.line)).toBeGreaterThanOrEqual(4.5);
    expect(c.line.toLowerCase()).not.toBe(c.accent.toLowerCase());
    expect(c.line.toLowerCase()).not.toBe(c.surface.toLowerCase());
  });
  it('is far from the active primary button: different fill and different letter colour', () => {
    expect(c.line).not.toBe(c.accent);
    expect(c.textMuted).not.toBe(c.onAccent);
  });
});
