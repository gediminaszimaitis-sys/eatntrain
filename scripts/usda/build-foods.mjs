// Builds data/usda/foods.csv from the USDA FoodData Central JSON files and data/usda/selection.csv.
// The big USDA files are NOT in git (put them anywhere outside the repository). Only the chosen rows are written,
// each with fdc_id, source and version, so the numbers can be traced back to USDA.
//
// Completeness rule (owner's decision): when the first choice has fewer than 8 known values and the proposed
// alternative (alt_fdc_id) has MORE known values, the WHOLE alternative row is used. Values of two sources are
// never mixed in one row. A replacement whose kcal or protein differs by more than 15 % is listed.
//
// Usage: node scripts/usda/build-foods.mjs --foundation FILE.json --sr-legacy FILE.json
// Exit code 1 when a selected food has an issue that is not a listed exception (nothing is "fixed" silently).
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
const convert = (hit) => convertUsdaFood(Object.fromEntries(hit.food.foodNutrients.map((n) => [n.nutrient.id, n.amount])));
const known = (c) => Object.values(c.values).filter((v) => v !== null).length;
const pct = (a, b) => (a === null || b === null || a === 0 ? null : Math.round(((b - a) / a) * 1000) / 10);

const fieldName = { 1008: 'Energy kcal (1008)', 2048: 'Atwater Specific (2048)', 2047: 'Atwater General (2047)', 1004: 'Total lipid (1004)', 1085: 'Total fat NLEA (1085)', 1079: 'Fiber (1079)', 2033: 'Fiber AOAC (2033)', 2000: 'Total Sugars (2000)', 1063: 'Sugars NLEA (1063)' };
const header = [
  'fdc_id', 'selected_fdc_id', 'source', 'source_version', 'usda_description', 'lt_name', 'aliases',
  'kcal', 'protein_g', 'fat_g', 'carbs_g_eu', 'fiber_g', 'sugar_g', 'sat_fat_g', 'salt_g', 'known_values',
  'carbs_by_difference_g', 'sodium_mg', 'energy_field', 'fat_field', 'fiber_field', 'sugar_field',
  'note', 'doubt', 'exception', 'replaced_description', 'replaced_known_values', 'kcal_change_pct', 'protein_change_pct', 'fat_change_pct', 'issues',
];
const lines = readFileSync(resolve(root, 'data/usda/selection.csv'), 'utf8').trim().split('\n').slice(1);
const out = [header.join(';')];
const report = { replaced: [], big: [], issues: [], exceptions: [], incomplete: [] };
const seen = new Set();
for (const line of lines) {
  const [id, ltName, aliases, doubt = '', altId = '', exception = '', note = ''] = line.split(';');
  const selectedId = Number(id);
  if (seen.has(selectedId)) throw new Error(`duplicate fdc_id ${selectedId}`);
  seen.add(selectedId);
  const primary = byId.get(selectedId);
  if (!primary) throw new Error(`fdc_id ${selectedId} not found in the USDA files`);
  let hit = primary;
  let c = convert(primary);
  let replaced = null;
  if (altId) {
    const alt = byId.get(Number(altId));
    if (!alt) throw new Error(`alt fdc_id ${altId} not found`);
    const ac = convert(alt);
    if (known(c) < 8 && known(ac) > known(c)) {
      replaced = { description: primary.food.description, known: known(c), c };
      hit = alt;
      c = ac;
    }
  }
  const v = c.values;
  const changes = replaced
    ? { kcal: pct(replaced.c.values.kcal, v.kcal), protein: pct(replaced.c.values.protein, v.protein), fat: pct(replaced.c.values.fat, v.fat) }
    : { kcal: null, protein: null, fat: null };
  if (replaced) {
    report.replaced.push(`${selectedId} -> ${hit.food.fdcId} ${ltName}`);
    if ([changes.kcal, changes.protein].some((x) => x !== null && Math.abs(x) > 15)) {
      report.big.push(`${ltName}: kcal ${changes.kcal} %, baltymai ${changes.protein} %`);
    }
  }
  // issues the owner has accepted as an explicit exception are not errors
  const issues = c.issues.filter((i) => !(exception && /^Skaidulos nežinomos/.test(i)));
  if (c.issues.length !== issues.length) report.exceptions.push(`${hit.food.fdcId} ${ltName}: ${exception}`);
  if (issues.length) report.issues.push(`${hit.food.fdcId} ${ltName}: ${issues.join(' | ')}`);
  if (known(c) < 8) report.incomplete.push({ id: hit.food.fdcId, name: ltName, missing: Object.entries(v).filter(([, x]) => x === null).map(([k]) => k) });
  const cell = (x) => (x === null || x === undefined ? '' : String(x));
  out.push([
    hit.food.fdcId, selectedId, hit.source, hit.version, hit.food.description, ltName, aliases,
    cell(v.kcal), cell(v.protein), cell(v.fat), cell(v.carbs), cell(v.fiber), cell(v.sugar), cell(v.satFat), cell(v.salt), known(c),
    cell(c.carbsByDifference), cell(c.sodiumMg),
    fieldName[c.fields.kcal] ?? '', fieldName[c.fields.fat] ?? '', fieldName[c.fields.fiber] ?? '', fieldName[c.fields.sugar] ?? '',
    note, doubt, exception, replaced ? replaced.description : '', replaced ? replaced.known : '',
    cell(changes.kcal), cell(changes.protein), cell(changes.fat), issues.join(' | '),
  ].join(';'));
}
writeFileSync(resolve(root, 'data/usda/foods.csv'), `${out.join('\n')}\n`);
console.log(`${lines.length} foods written to data/usda/foods.csv`);
console.log(`Replaced by the fuller SR Legacy row: ${report.replaced.length}`);
console.log(`kcal or protein changed by more than 15 %:\n  ${report.big.join('\n  ') || '-'}`);
console.log(`Accepted exceptions:\n  ${report.exceptions.join('\n  ') || '-'}`);
console.log(`Still with unknown values (null): ${report.incomplete.length}`);
for (const r of report.incomplete) console.log(`  ${r.id} ${r.name}: ${r.missing.join(', ')}`);
console.log(`Issues (block the import):\n  ${report.issues.join('\n  ') || '-'}`);
process.exit(report.issues.length ? 1 : 0);
