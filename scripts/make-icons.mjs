// Makes every app icon file from the two master drawings in assets/brand/ (icon.svg with rounded corners,
// icon-square.svg without). Run: PLAYWRIGHT_CHROMIUM_PATH=/path/to/chromium node scripts/make-icons.mjs
// (the browser only draws the SVG into a PNG; no extra npm packages). The generated files are committed, so the
// build never needs this script. Colours: #111312 (background), #C8F031 and #FFFFFF (letters) live only in the SVGs.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BRAND = 'assets/brand';
const read = (f) => readFileSync(`${BRAND}/${f}`, 'utf8').trim();
const rounded = read('icon.svg');
const square = read('icon-square.svg');
// The letters only: the two <path> elements of the master drawing.
const letters = square.match(/<path[^>]*\/>/g).join('');
const BG = '#111312';
// The letters' box in the 112 drawing is x 22.5..89.5, y 29.5..82.5 (stroke caps included): centre (56, 56), half-diagonal 42.7.
// Every variant uses this same centred drawing; the variants below only scale it around (56, 56).

/** The letters on a transparent or filled square, scaled around the centre of the drawing (112 x 112). */
const lettersSvg = ({ scale = 1, fill = null, mono = null }) => {
  const g = letters.replace(/stroke="#[0-9A-Fa-f]{6}"/g, (m) => (mono ? `stroke="${mono}"` : m));
  const t = `translate(56 56) scale(${scale}) translate(-56 -56)`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 112 112">${fill ? `<rect width="112" height="112" fill="${fill}"/>` : ''}<g transform="${t}">${g}</g></svg>`;
};

// name -> [svg, size, transparent]
const out = (path, svg, size, transparent) => ({ path, svg, size, transparent });
const jobs = [
  // web: browser tab
  out('public/favicon-16.png', rounded, 16, true),
  out('public/favicon-32.png', rounded, 32, true),
  out('public/favicon-48.png', rounded, 48, true), // only goes into favicon.ico
  // iPhone "Add to Home Screen": opaque, no rounded corners (iOS rounds them itself)
  out('public/apple-touch-icon.png', square, 180, false),
  // PWA "any": square, so a launcher that puts it on a plate shows no light corners
  out('public/icon-192.png', square, 192, false),
  out('public/icon-512.png', square, 512, false),
  // PWA maskable: full-bleed background, letters centred and 100 % scale (their box sits inside the 80 % safe circle: radius 42.7 of 44.8)
  out('public/icon-maskable-192.png', lettersSvg({ fill: BG }), 192, false),
  out('public/icon-maskable-512.png', lettersSvg({ fill: BG }), 512, false),
  // Expo (native, later): icon = opaque square 1024; Android adaptive: letters within the 66/108 safe circle (scale 0.8: radius 34.2 of 34.2), transparent;
  // monochrome = the same shape in one colour; splash = the same letters on transparent (the splash colour is #111312 in app.json)
  out('assets/images/icon.png', square, 1024, false),
  out('assets/images/android-icon-foreground.png', lettersSvg({ scale: 0.8 }), 1024, true),
  out('assets/images/android-icon-monochrome.png', lettersSvg({ scale: 0.8, mono: '#FFFFFF' }), 1024, true),
  out('assets/images/splash-icon.png', lettersSvg({ scale: 0.8 }), 1024, true),
];

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
const png = {};
for (const j of jobs) {
  const page = await browser.newPage({ viewport: { width: j.size, height: j.size }, deviceScaleFactor: 1 });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${j.size}px;height:${j.size}px}</style>${j.svg}`);
  png[j.path] = await page.screenshot({ type: 'png', omitBackground: j.transparent, clip: { x: 0, y: 0, width: j.size, height: j.size } });
  await page.close();
}
await browser.close();

mkdirSync('public', { recursive: true });
mkdirSync('assets/images', { recursive: true });
for (const [path, buf] of Object.entries(png)) if (path !== 'public/favicon-48.png') writeFileSync(path, buf);

// favicon.ico: PNG images inside an ICO container (16, 32, 48), supported by every current browser
const sizes = [16, 32, 48];
const images = sizes.map((s) => png[`public/favicon-${s}.png`]);
const head = Buffer.alloc(6);
head.writeUInt16LE(1, 2); // type: icon
head.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length;
const entries = sizes.map((s, i) => {
  const e = Buffer.alloc(16);
  e[0] = s; e[1] = s; // width, height
  e.writeUInt16LE(1, 4); // planes
  e.writeUInt16LE(32, 6); // bits per pixel
  e.writeUInt32LE(images[i].length, 8);
  e.writeUInt32LE(offset, 12);
  offset += images[i].length;
  return e;
});
writeFileSync('public/favicon.ico', Buffer.concat([head, ...entries, ...images]));
// favicon.svg: the master drawing itself (rounded corners)
writeFileSync('public/favicon.svg', `${rounded}\n`);
console.log('Icons written:', [...Object.keys(png).filter((p) => p !== 'public/favicon-48.png'), 'public/favicon.ico', 'public/favicon.svg'].join(', '));
