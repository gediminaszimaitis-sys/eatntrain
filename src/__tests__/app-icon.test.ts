/** @jest-environment node */
// The generated icon files in the repository: sizes, no transparency where the platform wants none, and the web manifest.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const file = (p: string) => readFileSync(p);
const text = (p: string) => readFileSync(p, 'utf8');

function png(p: string) {
  const b = file(p);
  expect(b.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return { b, w: b.readUInt32BE(16), h: b.readUInt32BE(20), depth: b[24], colour: b[25] };
}

/** Decodes an 8-bit RGB or RGBA PNG (no interlace); an RGB image has no alpha at all (reads as 255). Returns the lowest alpha and the pixel at (x, y) as RGBA. */
function pixels(p: string) {
  const { b, w, h, depth, colour } = png(p);
  expect(depth).toBe(8);
  expect([2, 6]).toContain(colour);
  const bpp = colour === 6 ? 4 : 3;
  const idat: Buffer[] = [];
  for (let o = 8; o < b.length; ) {
    const len = b.readUInt32BE(o);
    if (b.subarray(o + 4, o + 8).toString() === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const v = raw[y * (stride + 1) + 1 + i];
      const a = i >= bpp ? px[y * stride + i - bpp] : 0;
      const up = y > 0 ? px[(y - 1) * stride + i] : 0;
      const c = i >= bpp && y > 0 ? px[(y - 1) * stride + i - bpp] : 0;
      const paeth = () => { const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c); return pa <= pb && pa <= pc ? a : pb <= pc ? up : c; };
      px[y * stride + i] = (f === 0 ? v : f === 1 ? v + a : f === 2 ? v + up : f === 3 ? v + ((a + up) >> 1) : v + paeth()) & 255;
    }
  }
  let min = 255;
  if (bpp === 4) for (let i = 3; i < px.length; i += 4) min = Math.min(min, px[i]);
  const at = (x: number, y: number) => [...px.subarray(y * stride + x * bpp, y * stride + x * bpp + bpp)].concat(bpp === 3 ? [255] : []);
  return { w, h, minAlpha: min, at };
}

describe('the app icon files', () => {
  it('the master drawings: rounded and square, the same letters', () => {
    const rounded = text('assets/brand/icon.svg');
    const square = text('assets/brand/icon-square.svg');
    expect(rounded).toContain('rx="26"');
    expect(square).not.toContain('rx=');
    expect(rounded.replace(' rx="26"', '')).toBe(square);
    expect(rounded).toContain('viewBox="0 0 112 112"');
  });

  it('the master drawing: letters centred at 56 on both axes (square cap ends included) and E and T at least 4 units apart', () => {
    const svg = text('assets/brand/icon-square.svg');
    const stroke = 9;
    const boxes = [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => {
      // only M, h and v with absolute start and relative lengths, as the master uses
      let x = 0, y = 0;
      const xs: number[] = [], ys: number[] = [];
      for (const t of m[1].matchAll(/([Mhv])\s*(-?[\d.]+)(?:[ ,](-?[\d.]+))?/g)) {
        if (t[1] === 'M') { x = Number(t[2]); y = Number(t[3]); } else if (t[1] === 'h') x += Number(t[2]); else y += Number(t[2]);
        xs.push(x); ys.push(y);
      }
      const h = stroke / 2; // square caps extend half the stroke width beyond the path ends
      return { l: Math.min(...xs) - h, r: Math.max(...xs) + h, t: Math.min(...ys) - h, b: Math.max(...ys) + h };
    });
    expect(boxes).toHaveLength(2);
    const [e, t] = boxes;
    expect(e).toEqual({ l: 22.5, r: 51.5, t: 29.5, b: 82.5 });
    expect(t).toEqual({ l: 56.5, r: 89.5, t: 29.5, b: 82.5 });
    expect(Math.abs((e.l + t.r) / 2 - 56)).toBeLessThanOrEqual(1);
    expect(Math.abs((Math.min(e.t, t.t) + Math.max(e.b, t.b)) / 2 - 56)).toBeLessThanOrEqual(1);
    expect(t.l - e.r).toBeGreaterThanOrEqual(4);
  });

  /** Visible letter pixels (clearly lighter than the dark background, or opaque on a transparent file): bounding box and the widest empty gap between the letters. */
  function glyph(p: string) {
    const px = pixels(p);
    let l = px.w, r = -1, t = px.h, b = -1;
    const colHas = new Array<boolean>(px.w).fill(false);
    for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) {
      const [R, G, B, A] = px.at(x, y);
      if (A > 128 && (px.minAlpha === 0 || R + G + B > 300)) {
        l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1); colHas[x] = true;
      }
    }
    let gap = 0, run = 0;
    for (let x = l; x < r; x++) { run = colHas[x] ? 0 : run + 1; gap = Math.max(gap, run); }
    return { unit: px.w / 112, cx: (l + r) / 2, cy: (t + b) / 2, w: px.w, gap };
  }

  it.each([
    ['public/apple-touch-icon.png', 1], ['public/icon-512.png', 1], ['public/icon-192.png', 1], ['public/icon-maskable-512.png', 1], ['assets/images/icon.png', 1],
    ['assets/images/android-icon-foreground.png', 0.8], ['assets/images/splash-icon.png', 0.8],
  ])('%s: the rendered letters are centred (56 +- 1 of 112) on both axes and E and T are apart', (p, scale) => {
    const g = glyph(p);
    expect(Math.abs(g.cx / g.unit - 56)).toBeLessThanOrEqual(1);
    expect(Math.abs(g.cy / g.unit - 56)).toBeLessThanOrEqual(1);
    expect(g.gap / g.unit).toBeGreaterThanOrEqual(4 * scale - 0.5); // 4 units at full size, scaled with the drawing
  });

  it.each([
    ['public/favicon-16.png', 16], ['public/favicon-32.png', 32], ['public/apple-touch-icon.png', 180],
    ['public/icon-192.png', 192], ['public/icon-512.png', 512], ['public/icon-maskable-192.png', 192], ['public/icon-maskable-512.png', 512],
    ['assets/images/icon.png', 1024], ['assets/images/android-icon-foreground.png', 1024], ['assets/images/android-icon-monochrome.png', 1024], ['assets/images/splash-icon.png', 1024],
  ])('%s is %i x %i', (p, size) => {
    const { w, h } = png(p);
    expect([w, h]).toEqual([size, size]);
  });

  it('favicon.ico holds 16, 32 and 48 pixel images', () => {
    const b = file('public/favicon.ico');
    expect(b.readUInt16LE(2)).toBe(1);
    expect(b.readUInt16LE(4)).toBe(3);
    expect([b[6], b[22], b[38]]).toEqual([16, 32, 48]);
    const off = b.readUInt32LE(34);
    expect(b.readUInt32BE(off + 16)).toBe(32); // the second image really is a 32 pixel PNG
  });

  it('the apple-touch-icon, the PWA icons and the Expo icon have no transparency (corners are the dark background)', () => {
    for (const p of ['public/apple-touch-icon.png', 'public/icon-192.png', 'public/icon-512.png', 'public/icon-maskable-192.png', 'public/icon-maskable-512.png', 'assets/images/icon.png']) {
      const px = pixels(p);
      expect(px.minAlpha).toBe(255);
      expect(px.at(0, 0)).toEqual([0x11, 0x13, 0x12, 255]);
      expect(px.at(px.w - 1, px.h - 1)).toEqual([0x11, 0x13, 0x12, 255]);
    }
  });

  it('the Android foreground, monochrome and splash letters are on a transparent background, and the letters stay inside the safe circle', () => {
    for (const p of ['assets/images/android-icon-foreground.png', 'assets/images/android-icon-monochrome.png', 'assets/images/splash-icon.png']) {
      const px = pixels(p);
      expect(px.minAlpha).toBe(0);
      expect(px.at(0, 0)[3]).toBe(0);
      // no visible pixel outside the circle of 66/108 of the size (the Android adaptive-icon safe zone)
      const r = (66 / 108) * 0.5 * px.w;
      for (let y = 0; y < px.h; y += 7) for (let x = 0; x < px.w; x += 7) {
        if (Math.hypot(x - px.w / 2, y - px.h / 2) > r + 2) expect(px.at(x, y)[3]).toBe(0);
      }
    }
  });

  it('the maskable icons keep the letters inside the central 80 % circle', () => {
    const px = pixels('public/icon-maskable-512.png');
    const bg = [0x11, 0x13, 0x12, 255];
    const r = 0.4 * px.w;
    for (let y = 0; y < px.h; y += 3) for (let x = 0; x < px.w; x += 3) {
      if (Math.hypot(x - px.w / 2, y - px.h / 2) > r) expect(px.at(x, y)).toEqual(bg);
    }
  });

  it('the manifest names the app and lists the four icons that exist', () => {
    const m = JSON.parse(text('public/manifest.webmanifest'));
    expect(m).toMatchObject({ name: 'EATnTRAIN', short_name: 'EATnTRAIN', theme_color: '#111312', background_color: '#111312', display: 'standalone', start_url: '/' });
    for (const i of m.icons as { src: string; sizes: string }[]) {
      const { w, h } = png(`public${i.src}`);
      expect(`${w}x${h}`).toBe(i.sizes);
    }
    expect(m.icons.map((i: { sizes: string; purpose: string }) => `${i.purpose}:${i.sizes}`).sort()).toEqual(['any:192x192', 'any:512x512', 'maskable:192x192', 'maskable:512x512']);
  });

  it('the page head links them and the old Expo / green images are gone', () => {
    const html = text('public/index.html');
    for (const s of ['rel="apple-touch-icon" href="/apple-touch-icon.png"', 'rel="manifest" href="/manifest.webmanifest"', 'name="apple-mobile-web-app-title" content="EATnTRAIN"', 'rel="icon" href="/favicon.ico"']) expect(html).toContain(s);
    const app = JSON.parse(text('app.json')).expo;
    expect(app.android.adaptiveIcon.backgroundColor).toBe('#111312');
    expect(app.android.adaptiveIcon.backgroundImage).toBeUndefined();
    expect(app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-splash-screen')[1].backgroundColor).toBe('#111312');
    for (const p of ['assets/images/favicon.png', 'assets/images/android-icon-background.png']) expect(() => readFileSync(p)).toThrow();
  });
});
