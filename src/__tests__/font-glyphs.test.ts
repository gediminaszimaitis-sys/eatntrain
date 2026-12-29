import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FONT_FILE_NAMES } from '@/theme/fonts';
import { FONT } from '@/theme/typography';

// Reads the character map (cmap) of each TTF file, so a "Latin only" subset of a font can never slip in:
// Lithuanian letters, the quotes, the dashes and the minus sign must all be there.

/** Every code point the font has a glyph for, from its cmap table (formats 4 and 12). */
function cmapCodePoints(file: Buffer): Set<number> {
  const u16 = (o: number) => file.readUInt16BE(o);
  const u32 = (o: number) => file.readUInt32BE(o);
  const numTables = u16(4);
  let cmapOffset = -1;
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (file.toString('ascii', rec, rec + 4) === 'cmap') cmapOffset = u32(rec + 8);
  }
  if (cmapOffset < 0) throw new Error('no cmap table');
  const subtables = u16(cmapOffset + 2);
  const out = new Set<number>();
  for (let i = 0; i < subtables; i++) {
    const rec = cmapOffset + 4 + i * 8;
    const platform = u16(rec);
    const encoding = u16(rec + 2);
    const sub = cmapOffset + u32(rec + 4);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    const format = u16(sub);
    if (format === 4) {
      const segX2 = u16(sub + 6);
      const ends = sub + 14;
      const starts = ends + segX2 + 2;
      const deltas = starts + segX2;
      const ranges = deltas + segX2;
      for (let s = 0; s < segX2 / 2; s++) {
        const end = u16(ends + s * 2);
        const start = u16(starts + s * 2);
        const rangeOffset = u16(ranges + s * 2);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let glyph = 0;
          if (rangeOffset === 0) glyph = (c + u16(deltas + s * 2)) & 0xffff;
          else {
            const g = u16(ranges + s * 2 + rangeOffset + (c - start) * 2);
            glyph = g === 0 ? 0 : (g + u16(deltas + s * 2)) & 0xffff;
          }
          if (glyph !== 0) out.add(c);
        }
      }
    } else if (format === 12) {
      const groups = u32(sub + 12);
      for (let g = 0; g < groups; g++) {
        const start = u32(sub + 16 + g * 12);
        const end = u32(sub + 16 + g * 12 + 4);
        const firstGlyph = u32(sub + 16 + g * 12 + 8);
        for (let c = start; c <= end && end - start < 70000; c++) if (firstGlyph + (c - start) !== 0) out.add(c);
      }
    }
  }
  return out;
}

const LITHUANIAN = 'ąčęėįšųūžĄČĘĖĮŠŲŪŽ';
const PUNCTUATION = '„“”–−—…‘’';
const BASIC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:;!?()-+%/';

describe.each(Object.entries(FONT_FILE_NAMES))('font %s', (family, fileName) => {
  const codes = cmapCodePoints(readFileSync(join(__dirname, '../../assets/fonts', fileName)));
  const missing = (chars: string) => [...chars].filter((ch) => !codes.has(ch.codePointAt(0)!));

  it('has every Lithuanian letter', () => expect(missing(LITHUANIAN)).toEqual([]));
  it('has the quotes („ “), the dashes (–), the minus sign (−) and the ellipsis', () => expect(missing(PUNCTUATION)).toEqual([]));
  it('has the digits and the basic Latin letters', () => expect(missing(BASIC)).toEqual([]));
  it('is named like the family the app loads', () => expect(fileName.replace('.ttf', '')).toBe(family));
});

it('the six families are exactly the ones of the type scale', () => {
  expect(Object.keys(FONT_FILE_NAMES).sort()).toEqual(Object.values(FONT).sort());
});
