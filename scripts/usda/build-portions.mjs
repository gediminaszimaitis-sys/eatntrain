// Builds data/usda/portions.csv from the USDA FoodData Central JSON files and data/usda/portions-selection.csv.
// The big USDA files are NOT in git. Only the chosen portions are written, each with the USDA portion id,
// the original USDA wording and the version, so the grams can be traced back to USDA. Grams are never typed by hand:
// they are what USDA publishes (gram weight divided by the amount; only "1 x ..." portions are accepted).
//
// Usage: node scripts/usda/build-portions.mjs --foundation FILE.json --sr-legacy FILE.json [--all OUT.csv]
//   --all writes every USDA portion of every food in data/usda/foods.csv (for the review table; not for git).
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const files = { Foundation: arg('--foundation'), 'SR Legacy': arg('--sr-legacy') };
if (!files.Foundation || !files['SR Legacy']) {
  console.error('Usage: build-portions.mjs --foundation FILE.json --sr-legacy FILE.json [--all OUT.csv]');
  process.exit(2);
}
const root = resolve(import.meta.dirname, '..', '..');
const versionOf = (file) => (basename(file).match(/(\d{4}-\d{2}(?:-\d{2})?)\.json$/) ?? [])[1] ?? 'unknown';
const byId = new Map();
for (const [source, file] of Object.entries(files)) {
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  for (const f of parsed.FoundationFoods ?? parsed.SRLegacyFoods) byId.set(String(f.fdcId), { source, version: versionOf(file), food: f });
}
const table = (file) => {
  const [head, ...lines] = readFileSync(resolve(root, file), 'utf8').trim().split('\n');
  const cols = head.split(';');
  return lines.map((l) => Object.fromEntries(l.split(';').map((v, i) => [cols[i], v])));
};
const foods = table('data/usda/foods.csv');
const modifier = (p) => [p.measureUnit && p.measureUnit.name !== 'undetermined' ? p.measureUnit.name : '', p.modifier ?? ''].filter(Boolean).join(' ').trim();
const clean = (s) => s.replaceAll(';', ',').replaceAll('\n', ' ');

if (arg('--all')) {
  const all = ['fdc_id;lt_name;usda_portion_id;amount;usda_portion;gram_weight;grams_for_one'];
  for (const f of foods) {
    for (const p of byId.get(f.fdc_id).food.foodPortions ?? []) {
      all.push([f.fdc_id, f.lt_name, p.id, p.amount, clean(modifier(p)), p.gramWeight, Math.round((p.gramWeight / p.amount) * 10) / 10].join(';'));
    }
  }
  writeFileSync(arg('--all'), all.join('\n') + '\n');
}

const known = new Set(foods.map((f) => f.fdc_id));
const out = ['fdc_id;usda_portion_id;label;grams;usda_portion;source_version'];
const seen = new Set();
for (const s of table('data/usda/portions-selection.csv')) {
  if (!known.has(s.fdc_id)) throw new Error(`${s.fdc_id} is not in data/usda/foods.csv`);
  const hit = byId.get(s.fdc_id);
  const p = (hit.food.foodPortions ?? []).find((x) => String(x.id) === s.usda_portion_id);
  if (!p) throw new Error(`portion ${s.usda_portion_id} not found for ${s.fdc_id}`);
  if (p.amount !== 1) throw new Error(`portion ${s.usda_portion_id} is "${p.amount} x", only "1 x" portions are accepted`);
  if (!(p.gramWeight > 0)) throw new Error(`portion ${s.usda_portion_id} has no gram weight`);
  const key = `${s.fdc_id}|${s.label_lt}`;
  if (seen.has(key)) throw new Error(`duplicate label ${key}`);
  seen.add(key);
  out.push([s.fdc_id, s.usda_portion_id, s.label_lt, p.gramWeight, clean(modifier(p)), `${hit.source} ${hit.version}`].join(';'));
}
writeFileSync(resolve(root, 'data/usda/portions.csv'), out.join('\n') + '\n');
console.log(`portions.csv: ${out.length - 1} portions`);
