// Stage 1 of the product base growth (task 1.9, PR 2): turns the hand-curated list data/usda/stage1-curated.csv into
//   data/usda/stage1-selection.csv   every curated row with its status (selected / rejected / deferred), dataset and the reason
//   data/usda/stage1-foods.csv       the accepted rows, in the column shape of foods.csv plus prep, data_type, food_group, common ...
//   data/usda/stage1-rejected.csv    rows that failed a check, with the reason (nothing is fixed or dropped silently)
//   data/usda/deferred.csv           drinks and other liquids: reference_foods has no ml basis (see docs/SPRENDIMAI.md 1.3b)
//   data/usda/stage1-name-review.csv the ~50 most doubtful Lithuanian names (for the owner)
//   data/usda/stage1-summary.md      counts
// The big USDA files are NOT in git: put them anywhere outside the repository. Only the chosen rows are written, each with
// fdc_id, dataset and version, so every number can be traced back to USDA FoodData Central (public domain, CC0 1.0).
//
// Usage: node scripts/usda/select-stage1.mjs --foundation FILE.json --sr-legacy FILE.json --survey FILE.json [--survey-version 2021-2023]
// Exit code 1 when a row failed a check that nobody has looked at (data/usda/stage1-review.csv); code 2 for a usage error.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import {
  buildStage1, COMMON_MAX, curatedFromCsv, foldName, foodsRow, parseCsv, reviewsFromCsv, STAGE1_FOODS_COLUMNS, toCsv,
} from '../../src/domain/usda-stage1.ts';

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const files = { Foundation: arg('--foundation'), 'SR Legacy': arg('--sr-legacy'), FNDDS: arg('--survey') };
if (!files.Foundation || !files['SR Legacy'] || !files.FNDDS) {
  console.error('Usage: select-stage1.mjs --foundation FILE.json --sr-legacy FILE.json --survey FILE.json [--survey-version 2021-2023]');
  process.exit(2);
}
const root = resolve(import.meta.dirname, '..', '..');
const d = (f) => resolve(root, 'data/usda', f);
const read = (f) => (existsSync(d(f)) ? readFileSync(d(f), 'utf8') : '');
const versionOf = (file) => (basename(file).match(/(\d{4}-\d{2}(?:-\d{2})?)\.json$/) ?? [])[1] ?? 'unknown';
const versions = { Foundation: versionOf(files.Foundation), 'SR Legacy': versionOf(files['SR Legacy']), FNDDS: arg('--survey-version') ?? '2021-2023' };

const usda = new Map();
for (const [dataset, file] of Object.entries(files)) {
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  const list = parsed.FoundationFoods ?? parsed.SRLegacyFoods ?? parsed.SurveyFoods;
  for (const food of list) usda.set(food.fdcId, { dataset, version: versions[dataset], food });
}

const existing = parseCsv(read('foods.csv'));
const existingIds = new Set(existing.flatMap((r) => [r.fdc_id, r.selected_fdc_id]));
const existingNames = new Set(existing.map((r) => foldName(r.lt_name)));
const curated = curatedFromCsv(parseCsv(read('stage1-curated.csv')));
const reviews = reviewsFromCsv(parseCsv(read('stage1-review.csv')));

const r = buildStage1({ usda, curated, reviews, existingIds, existingNames });

// ---- stage1-foods.csv (sorted by fdc_id so the file is reproducible)
const selected = [...r.selected].sort((a, b) => a.fdc_id - b.fdc_id);
writeFileSync(d('stage1-foods.csv'), toCsv(STAGE1_FOODS_COLUMNS, selected.map(foodsRow)));

// ---- stage1-rejected.csv
writeFileSync(d('stage1-rejected.csv'), toCsv(
  ['fdc_id', 'dataset', 'usda_description', 'lt_name', 'kinds', 'reason', 'acknowledged'],
  r.rejected.map((x) => [x.fdc_id, x.dataset, x.description, x.lt_name, x.kinds.join('|'), x.reason, x.acknowledged]),
));

// ---- deferred.csv
writeFileSync(d('deferred.csv'), toCsv(
  ['fdc_id', 'source', 'usda_description', 'lt_name', 'kcal_per_100', 'reason'],
  [...r.deferred].sort((a, b) => a.fdc_id - b.fdc_id).map((x) => [x.fdc_id, x.source, x.description, x.lt_name, x.kcal, x.reason]),
));

// ---- stage1-selection.csv
const status = new Map();
for (const s of r.selected) status.set(String(s.fdc_id), 'selected');
for (const x of r.rejected) status.set(x.fdc_id, 'rejected');
for (const x of r.deferred) status.set(String(x.fdc_id), 'deferred');
const byId = new Map(r.selected.map((s) => [String(s.fdc_id), s]));
writeFileSync(d('stage1-selection.csv'), toCsv(
  ['fdc_id', 'dataset', 'source_version', 'usda_description', 'lt_name', 'food_group', 'common_proposal', 'status', 'prep', 'prep_doubt', 'known_values', 'reason'],
  curated.map((c) => {
    const e = usda.get(Number(c.fdc_id));
    const s = byId.get(c.fdc_id);
    return [c.fdc_id, e.dataset, e.version, e.food.description, c.lt_name, c.food_group, c.common, status.get(c.fdc_id), s?.prep ?? '', s?.prep_doubt ?? '', s?.known ?? '', s?.reason ?? (c.food_group === 'gėrimai' ? 'gėrimas: atidėta (reikia ml vieneto)' : '')];
  }).sort((a, b) => Number(a[0]) - Number(b[0])),
));

// ---- stage1-name-review.csv: the most doubtful names, with the reason and alternatives written by hand in stage1-name-doubts.csv
const doubts = parseCsv(read('stage1-name-doubts.csv'));
const reviewRows = doubts.map((x) => {
  const s = byId.get(x.fdc_id);
  if (!s) throw new Error(`stage1-name-doubts.csv: fdc_id ${x.fdc_id} is not a selected food`);
  // owner_name = the name the owner decided (stage1-name-doubts.csv); it must be exactly the selected name
  if (x.owner_name && x.owner_name !== s.lt_name) throw new Error(`stage1-name-doubts.csv: ${x.fdc_id} owner name differs from the curated name`);
  if (x.owner_name && !s.name_reviewed) throw new Error(`stage1-name-doubts.csv: ${x.fdc_id} has an owner name but name_reviewed is false`);
  return [s.fdc_id, s.usda_description, s.lt_name, x.why, x.alternatives, x.owner_name ? 'savininko sprendimas' : 'laukia'];
});
writeFileSync(d('stage1-name-review.csv'), toCsv(['fdc_id', 'usda_description', 'lt_name', 'why_doubtful', 'alternatives', 'owner_status'], reviewRows));

// ---- stage1-summary.md
const count = (rows, f) => {
  const m = new Map();
  for (const x of rows) m.set(f(x), (m.get(f(x)) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};
const table = (rows) => rows.map(([k, n]) => `| ${k} | ${n} |`).join('\n');
const composedCount = parseCsv(read('composed.csv')).length;
const partial = selected.filter((s) => s.known < 8);
const md = `# 1.9 PR 2: 1 etapo atranka (sugeneruota \`scripts/usda/select-stage1.mjs\`)

Nekeiskite ranka: failas perrašomas paleidus scenarijų. Šaltiniai ir licencija: \`data/usda/SOURCES.md\`.

| Rodiklis | Kiekis |
| --- | --- |
| Atrinkta (\`stage1-foods.csv\`) | ${selected.length} |
| Atmesta tikrinant (\`stage1-rejected.csv\`) | ${r.rejected.length} (iš jų nepatikrintų: ${r.unacknowledged.length}) |
| Atidėta: gėrimai (\`deferred.csv\`), reikia ml vieneto | ${r.deferred.length} |
| Sudaryti lietuviški patiekalai (\`composed.csv\`) | ${composedCount} |
| Į dažnų sąrašą siūloma (\`common\`, riba ${COMMON_MAX}) | ${selected.filter((s) => s.common).length} |
| Su abejotinu paruošimo būdu (\`prep_doubt\`) | ${selected.filter((s) => s.prep_doubt).length} |
| Su abejotinu lietuvišku pavadinimu (\`name_doubt\`), dar nepatikrintu | ${selected.filter((s) => s.name_doubt).length} |
| Savininko patikrinti pavadinimai (\`name_reviewed\`) | ${selected.filter((s) => s.name_reviewed).length} (iš ${reviewRows.length} išsiųstų) |
| Su nežinomomis vertėmis (null), ne visos 8 žinomos | ${partial.length} |
| Priimtos išimtys (\`stage1-review.csv\`) | ${selected.filter((s) => s.exception).length} |

## Pagal duomenų rinkinį

| Rinkinys | Kiekis |
| --- | --- |
${table(count(selected, (s) => `${s.source} ${s.source_version}`))}

## Pagal paruošimo būdą (\`prep\`)

| prep | Kiekis |
| --- | --- |
${table(count(selected, (s) => s.prep))}

## Pagal maisto grupę (\`food_group\`)

| Grupė | Kiekis |
| --- | --- |
${table(count(selected, (s) => s.food_group))}

## Rankinis paruošimo būdo patikslinimas

Eilučių, kuriose peržiūrėta reikšmė skiriasi nuo taisyklės ar taisyklė abejojo: ${r.prepOverrides.length} (taisyklės: \`src/domain/usda-prep.ts\`).
`;
writeFileSync(d('stage1-summary.md'), md);

console.log(`${selected.length} foods selected, ${r.rejected.length} rejected (${r.unacknowledged.length} not looked at), ${r.deferred.length} drinks deferred`);
console.log(`common: ${selected.filter((s) => s.common).length}, prep_doubt: ${selected.filter((s) => s.prep_doubt).length}, name_doubt: ${selected.filter((s) => s.name_doubt).length}`);
for (const x of r.unacknowledged) console.log(`  NOT LOOKED AT ${x.fdc_id} ${x.lt_name}: ${x.reason}`);
const tooMany = selected.filter((s) => s.common).length > COMMON_MAX;
if (tooMany) console.log(`  too many common foods (limit ${COMMON_MAX})`);
process.exit(r.unacknowledged.length > 0 || tooMany ? 1 : 0);
