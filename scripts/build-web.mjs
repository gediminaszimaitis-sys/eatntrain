// Builds the web app into dist/ (or --out=DIR):
//   --target=production  the real app: needs the Supabase address and publishable key
//   --target=preview     sketches only (ribbon "BANDYMŲ APLINKA"): never gets the real address or key
// On Cloudflare the branch decides (WORKERS_CI_BRANCH): main = production, any other branch = preview,
// even if --target=production is given.
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { planBuild, secretValues, findLeaks, URL_NAME, KEY_NAME } = require('./lib/build-plan.cjs');

const argv = process.argv.slice(2);
const plan = planBuild({ argv, env: process.env });
if (plan.errors.length > 0) {
  console.error(`Nepavyko pradėti statymo (${plan.target ?? 'tikslas nežinomas'}):`);
  for (const e of plan.errors) console.error(` - ${e}`);
  process.exit(1);
}

if (argv.includes('--plan')) {
  // Shows the decision without building (used by tests).
  console.log(JSON.stringify({ target: plan.target, overrides: plan.overrides }));
  process.exit(0);
}

const out = argv.find((a) => a.startsWith('--out='))?.slice('--out='.length) ?? 'dist';
console.log(`Statoma: ${plan.target} -> ${out}`);
execSync(`npx expo export --platform web --output-dir ${out}`, {
  stdio: 'inherit',
  env: { ...process.env, ...plan.overrides },
});

// The barcode reader's WASM file is served from our own site (/zxing/...), never from a CDN: it is copied from the installed package.
mkdirSync(join(out, 'zxing'), { recursive: true });
copyFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', join(out, 'zxing', 'zxing_reader.wasm'));

const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const files = walk(out)
  .filter((p) => /\.(js|html|json|css|map)$/.test(p))
  .map((path) => ({ path, text: readFileSync(path, 'utf8') }));

// 1. Nothing that looks like a secret may be inside the built files.
const forbidden = secretValues(process.env);
// 2. A preview must not contain the real address or key either.
if (plan.target === 'preview') {
  for (const name of [URL_NAME, KEY_NAME]) {
    const value = process.env[name]?.trim();
    if (value) forbidden.push({ name, value: name === URL_NAME ? new URL(value).host : value });
  }
}
const leaks = findLeaks(files, forbidden);
if (leaks.length > 0) {
  console.error('Statymas sustabdytas, nes išvestyje rasta to, ko ten būti negali:');
  for (const l of leaks) console.error(` - ${l}`);
  process.exit(1);
}
console.log('Patikra: išvestyje slaptų reikšmių nerasta.');
