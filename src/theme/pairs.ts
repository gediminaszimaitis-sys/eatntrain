// Every colour pair the design uses, with the contrast it must reach. One list for the contrast test and for /dizainas.
//   text pairs: 4.5:1 (WCAG AA).   graphic pairs (frames, bar fills, the ring): 3:1 (WCAG non-text contrast).
//   `line` is a divider only (about 1.2:1) and is deliberately not in the list: nothing the person must find is drawn with it.
import { contrastRatio } from './contrast';
import type { Tokens } from './tokens';

export type ContrastPair = { label: string; fg: string; bg: string; min: number; kind: 'text' | 'graphic' };

export function contrastPairs(t: Tokens): ContrastPair[] {
  const { color: c, macro: m, state: s } = t;
  const out: ContrastPair[] = [];
  const text = (label: string, fg: string, bg: string) => out.push({ label, fg, bg, min: 4.5, kind: 'text' });
  const graphic = (label: string, fg: string, bg: string) => out.push({ label, fg, bg, min: 3, kind: 'graphic' });

  text('text / bg', c.text, c.bg);
  text('text / surface', c.text, c.surface);
  text('text / accentSoft', c.text, c.accentSoft);
  text('textMuted / bg', c.textMuted, c.bg);
  text('textMuted / surface', c.textMuted, c.surface);
  text('textMuted / accentSoft', c.textMuted, c.accentSoft);
  text('onPrimary / primary', c.onPrimary, c.primary);
  text('onAccent / accent', c.onAccent, c.accent);
  text('primary / bg', c.primary, c.bg);
  text('primary / surface', c.primary, c.surface);
  text('primary / accentSoft', c.primary, c.accentSoft);
  text('onInk / ink', c.onInk, c.ink);
  text('over text / bg', c.over, c.bg);
  text('over text / surface', c.over, c.surface);
  for (const k of ['protein', 'fat', 'carbs'] as const) {
    text(`${k} text / surface`, m[k].text, c.surface);
    text(`${k} text / bg`, m[k].text, c.bg);
    text(`${k} text / accentSoft`, m[k].text, c.accentSoft);
  }
  for (const k of ['verified', 'estimated', 'unclear', 'error'] as const) {
    text(`${k} / its background`, s[k].text, s[k].bg);
    text(`${k} / surface`, s[k].text, c.surface);
    text(`${k} / bg`, s[k].text, c.bg);
  }

  graphic('lineStrong / bg', c.lineStrong, c.bg);
  graphic('lineStrong / surface', c.lineStrong, c.surface);
  graphic('lineStrong / accentSoft', c.lineStrong, c.accentSoft);
  for (const k of ['protein', 'fat', 'carbs'] as const) {
    graphic(`${k} fill / surface`, m[k].fill, c.surface);
    graphic(`${k} fill / bg`, m[k].fill, c.bg);
    graphic(`${k} fill / accentSoft`, m[k].fill, c.accentSoft);
  }
  graphic('ring line (primary) / bg', c.primary, c.bg);
  graphic('ring line (primary) / surface', c.primary, c.surface);
  graphic('ring line (primary) / line track', c.primary, c.line);
  graphic('selected frame (primary) / accentSoft', c.primary, c.accentSoft);
  graphic('over arc / line track', c.over, c.line);
  // The arc lies on the full ring (primary). 3:1 in the light theme; in the dark theme the lime ring is too bright for a red that is
  // also readable as text (it would have to be in a 214–216 luminance band), so the arc is dashed there (and in light, for one look): see OVER_DASHED.
  if (t.name === 'light') graphic('over arc / full ring (primary)', c.over, c.primary);
  return out;
}

export const pairRatio = (p: ContrastPair): number => contrastRatio(p.fg, p.bg);
