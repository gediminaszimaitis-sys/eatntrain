// Builds data/usda/foods.csv from the USDA FoodData Central JSON files and data/usda/selection.csv.
// The big USDA files are NOT in git (put them anywhere outside the repository). Only the chosen rows are written,
// each with fdc_id, source and version, so the numbers can be traced back to USDA.
//
// Usage: node scripts/usda/build-foods.mjs --foundation FILE.json --sr-legacy FILE.json
// Exit code 1 when a selected food has an issue (see src/domain/usda-import.ts): nothing is "fixed" silently.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { convertUsdaFood } from '../../src/domain/usda-import.ts';

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const files = { Foundation: arg('--foundation'), 'SR Legacy': arg('--sr-legacy') };
if (!files.Foundation || !files['SR Legacy']) {
  console.error('Usage: build-foods.mjs --foundation FILE.json --sr-legacy FILE.json');
  process.exit(2);
}
const root = resolve(import.meta.dirname, '..', '..');
const versionOf = (file) => (basename(file).match(/(\d{4}-\d{2}(?:-\d{2})?)\.json$/) ?? [])[1] ?? 'unknown';

const byId = new Map();
for (const [source, file] of Object.entries(files)) {
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  const list = parsed.FoundationFoods ?? parsed.SRLegacyFoods;
  for (const f of list) byId.set(f.fdcId, { source, version: versionOf(file), food: f });
}

const lines = readFileSync(resolve(root, 'data/usda/selection.csv'), 'utf8').trim().split('\n').slice(1);
const header = [
  'fdc_id', 'source', 'source_version', 'usda_description', 'lt_name', 'aliases',
  'kcal', 'protein_g', 'fat_g', 'carbs_g_eu', 'fiber_g', 'sugar_g', 'sat_fat_g', 'salt_g',
  'carbs_by_difference_g', 'sodium_mg', 'energy_field', 'fat_field', 'fiber_field', 'sugar_field', 'doubt', 'issues',
  // a proposed replacement from the other USDA set when the first choice cannot be converted (fibre unknown); not imported
  'alt_fdc_id', 'alt_usda_description', 'alt_kcal', 'alt_protein_g', 'alt_fat_g', 'alt_carbs_g_eu', 'alt_fiber_g', 'alt_issues',
];
const out = [header.join(';')];
let bad = 0;
const seen = new Set();
for (const line of lines) {
  const [id, ltName, aliases, doubt = '', altId = ''] = line.split(';');
  const fdcId = Number(id);
  if (seen.has(fdcId)) throw new Error(`duplicate fdc_id ${fdcId}`);
  seen.add(fdcId);
  const hit = byId.get(fdcId);
  if (!hit) throw new Error(`fdc_id ${fdcId} not found in the USDA files`);
  const amounts = {};
  for (const n of hit.food.foodNutrients) amounts[n.nutrient.id] = n.amount;
  const c = convertUsdaFood(amounts);
  const alt = altId ? byId.get(Number(altId)) : undefined;
  if (altId && !alt) throw new Error(`alt fdc_id ${altId} not found`);
  const altC = alt ? convertUsdaFood(Object.fromEntries(alt.food.foodNutrients.map((n) => [n.nutrient.id, n.amount]))) : undefined;
  if (c.issues.length) bad++;
  const v = c.values;
  const cell = (x) => (x === null || x === undefined ? '' : String(x));
  const fieldName = { 1008: 'Energy kcal (1008)', 2048: 'Atwater Specific (2048)', 2047: 'Atwater General (2047)', 1004: 'Total lipid (1004)', 1085: 'Total fat NLEA (1085)', 1079: 'Fiber (1079)', 2033: 'Fiber AOAC (2033)', 2000: 'Total Sugars (2000)', 1063: 'Sugars NLEA (1063)' };
  out.push([
    fdcId, hit.source, hit.version, hit.food.description, ltName, aliases,
    cell(v.kcal), cell(v.protein), cell(v.fat), cell(v.carbs), cell(v.fiber), cell(v.sugar), cell(v.satFat), cell(v.salt),
    cell(c.carbsByDifference), cell(c.sodiumMg),
    fieldName[c.fields.kcal] ?? '', fieldName[c.fields.fat] ?? '', fieldName[c.fields.fiber] ?? '', fieldName[c.fields.sugar] ?? '',
    doubt, c.issues.join(' | '),
    altId, alt ? alt.food.description : '', cell(altC?.values.kcal), cell(altC?.values.protein), cell(altC?.values.fat),
    cell(altC?.values.carbs), cell(altC?.values.fiber), altC ? altC.issues.join(' | ') : '',
  ].join(';'));
}
writeFileSync(resolve(root, 'data/usda/foods.csv'), `${out.join('\n')}\n`);
console.log(`${lines.length} foods written to data/usda/foods.csv; ${bad} with issues.`);
process.exit(bad ? 1 : 0);
