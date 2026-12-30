// Writes the stage 1 data migrations (task 1.9, PR 3) from the reviewed CSV files that are in git:
//   data/usda/stage1-foods.csv  (762 USDA foods, split into batches of ~190 rows)  ->  *_reference_data_stage1_01..04.sql
//   data/usda/composed.csv      (32 Lithuanian dishes made from USDA ingredients)   ->  *_reference_data_stage1_composed.sql
// The file names contain "_reference_data_" on purpose: scripts/restore-backup.sh runs every such file again after a restore.
// The result is deterministic (the same CSV gives byte-identical files); a Jest test runs this script with --check, so nobody
// can edit a generated migration by hand. Every row is validated against the table checks BEFORE anything is written.
// Usage: node scripts/usda/make-stage1-migrations.mjs          (writes the files)
//        node scripts/usda/make-stage1-migrations.mjs --check  (exit 1 if a file differs from what the CSV gives)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
const dir = resolve(root, 'supabase/migrations');
const BATCHES = 4;
const STAMP = '202701090901'; // first file 20270109090100; the following ones count up
const LICENSE_USDA = 'CC0 1.0 (USDA FoodData Central, public domain)';
const LICENSE_COMPOSED = 'sudaryta iš USDA ingredientų (CC0 1.0)';
const COMPOSED_VERSION = 'Sudaryta iš USDA ingredientų 2026-12';
const COMPOSED_URL = 'https://fdc.nal.usda.gov/';
const COMPOSED_NOTE = 'Sudaryta pagal tipinį naminį receptą: įvertis, ne matavimas.';
const PREPS = ['raw', 'dry', 'boiled', 'stewed', 'baked', 'grilled', 'pan_fried', 'deep_fried', 'breaded_fried', 'cured', 'processed', 'asis', 'unknown'];
const DATA_TYPES = ['foundation', 'sr_legacy', 'fndds'];
const batchId = (n) => `5d1a0000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;

const readCsv = (f) => {
  const [head, ...lines] = readFileSync(resolve(root, 'data/usda', f), 'utf8').trim().split('\n');
  const cols = head.split(';');
  return lines.map((l) => {
    const v = l.split(';');
    if (v.length !== cols.length) throw new Error(`${f}: a row has ${v.length} fields, expected ${cols.length}: ${l.slice(0, 60)}`);
    return Object.fromEntries(v.map((x, i) => [cols[i], x]));
  });
};

const str = (s) => `'${s.replaceAll("'", "''")}'`;
const num = (s) => (s === '' || s === undefined ? 'null' : String(Number(s)));
const val = (s) => (s === '' || s === undefined ? null : Number(s));
const aliasText = (s) => s.split('|').join(' ');

// the table checks, repeated here so that a wrong row stops the generator instead of the real database
function per100Valid(k, p, f, c, fi, su, sa, sl) {
  const between = (x, hi) => x === null || (x >= 0 && x <= hi);
  return between(k, 1000) && between(p, 100) && between(f, 100) && between(c, 100) && between(fi, 100) && between(su, 100) && between(sa, 100) && between(sl, 100)
    && (su === null || c === null || su <= c + 0.5) && (sa === null || f === null || sa <= f + 0.5) && (p ?? 0) + (f ?? 0) + (c ?? 0) <= 100.5;
}
const fits = (s, scale) => s === '' || (/^-?\d+(\.\d+)?$/.test(s) && (s.split('.')[1] ?? '').length <= scale);
function validate(id, r, v, problems) {
  const bad = (m) => problems.push(`${id}: ${m}`);
  if (!per100Valid(val(v.kcal), val(v.protein), val(v.fat), val(v.carbs), val(v.fiber), val(v.sugar), val(v.sat), val(v.salt))) bad('per100_valid would refuse the values');
  if (!fits(v.kcal, 1)) bad('kcal has more than 1 decimal');
  for (const k of ['protein', 'fat', 'carbs', 'fiber', 'sugar', 'sat', 'salt']) if (!fits(v[k], 3)) bad(`${k} has more than 3 decimals`);
  if (v.kcal === '' || v.protein === '' || v.fat === '' || v.carbs === '') bad('a core value is unknown');
  if (r.name.trim() === '' || r.name.length > 200) bad('name length');
  if (r.name_en !== null && r.name_en.length > 200) bad('name_en longer than 200');
  if (aliasText(r.aliases).length > 500) bad('aliases longer than 500 characters');
  if (r.note !== null && r.note.length > 500) bad('note longer than 500');
  if (!PREPS.includes(r.prep)) bad(`prep ${r.prep}`);
  if (r.food_group === '' || r.food_group.length > 60) bad('food_group length');
  if (r.composition !== null) {
    if (r.composition.length > 4000) bad('composition longer than 4000');
    if (r.data_type !== 'composed' || !/^LT-[a-z0-9-]+$/.test(r.source_id)) bad('composed rule');
  } else if (r.data_type === 'composed') bad('composed without composition');
}

const problems = [];
const stage1 = readCsv('stage1-foods.csv').map((x) => {
  if (x.issues) problems.push(`${x.fdc_id}: unresolved issues`);
  if (!DATA_TYPES.includes(x.data_type)) problems.push(`${x.fdc_id}: data_type ${x.data_type}`);
  const row = {
    source_id: x.fdc_id, name: x.lt_name, name_en: x.usda_description, aliases: x.aliases, note: x.note || null,
    extra: x.sodium_mg === '' ? '{}' : JSON.stringify({ sodium_mg: Number(x.sodium_mg) }),
    cbd: x.carbs_by_difference_g, energy_field: x.energy_field || null,
    version: `${x.source} ${x.source_version}`, url: `https://fdc.nal.usda.gov/food-details/${x.fdc_id}/nutrients`,
    prep: x.prep, data_type: x.data_type, food_group: x.food_group, common: x.common === 'true', name_reviewed: x.name_reviewed === 'true', composition: null,
  };
  validate(x.fdc_id, row, { kcal: x.kcal, protein: x.protein_g, fat: x.fat_g, carbs: x.carbs_g_eu, fiber: x.fiber_g, sugar: x.sugar_g, sat: x.sat_fat_g, salt: x.salt_g }, problems);
  return { row, v: { kcal: x.kcal, protein: x.protein_g, fat: x.fat_g, carbs: x.carbs_g_eu, fiber: x.fiber_g, sugar: x.sugar_g, sat: x.sat_fat_g, salt: x.salt_g } };
});
const composed = readCsv('composed.csv').map((x) => {
  if (x.license !== LICENSE_COMPOSED) problems.push(`${x.source_id}: unexpected licence`);
  const row = {
    source_id: x.source_id, name: x.lt_name, name_en: null, aliases: x.aliases, note: COMPOSED_NOTE, extra: '{}', cbd: '', energy_field: null,
    version: COMPOSED_VERSION, url: COMPOSED_URL, prep: x.prep, data_type: 'composed', food_group: x.food_group, common: x.common === 'true',
    name_reviewed: true, composition: x.composition,
  };
  const v = { kcal: x.kcal, protein: x.protein_g, fat: x.fat_g, carbs: x.carbs_g, fiber: x.fiber_g, sugar: x.sugar_g, sat: x.sat_fat_g, salt: x.salt_g };
  validate(x.source_id, row, v, problems);
  return { row, v };
});

// every ingredient of a composed dish must be one of the foods in the base (the 76, or a stage 1 row)
const known = new Set(readCsv('foods.csv').map((x) => x.fdc_id));
for (const s of stage1) known.add(s.row.source_id);
for (const c of composed) {
  let comp;
  try { comp = JSON.parse(c.row.composition); } catch { problems.push(`${c.row.source_id}: composition is not JSON`); continue; }
  for (const i of comp.items) if (!known.has(i.source_id)) problems.push(`${c.row.source_id}: ingredient ${i.source_id} is not in the base`);
}
const names = new Map();
for (const { row } of [...stage1, ...composed]) {
  const k = row.name.normalize('NFC').toLowerCase();
  if (names.has(k)) problems.push(`duplicate name: ${row.name}`);
  names.set(k, row.source_id);
}
if (new Set([...stage1, ...composed].map((x) => x.row.source_id)).size !== stage1.length + composed.length) problems.push('duplicate source_id');
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}

const tuple = ({ row, v }, withComposition) => {
  const parts = [
    str(row.source_id), str(row.name), row.name_en === null ? 'null' : str(row.name_en),
    num(v.kcal), num(v.protein), num(v.fat), num(v.carbs), num(v.fiber), num(v.sugar), num(v.sat), num(v.salt),
    `${str(row.extra)}::jsonb`, str(aliasText(row.aliases)), row.note === null ? 'null' : str(row.note), 'false',
    row.cbd === '' ? 'null::numeric' : num(row.cbd), row.energy_field === null ? 'null' : str(row.energy_field), str(row.version), str(row.url),
    str(row.prep), str(row.data_type), str(row.food_group), String(row.common), String(row.name_reviewed),
  ];
  if (withComposition) parts.push(`${str(row.composition)}::jsonb`);
  return `  (${parts.join(', ')})`;
};

const COLS = `source_id, name, name_en, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100,
  sugar_g_per100, sat_fat_g_per100, salt_g_per100, extra_nutrients, aliases, note, doubtful,
  carbs_by_difference_g_per100, energy_field, source_version, source_url,
  prep, data_type, food_group, common, name_reviewed`;

function file(title, csvName, batch, items, license, withComposition, extraNote) {
  const cols = withComposition ? `${COLS},\n  composition` : COLS;
  return `-- Task 1.9, PR 3: ${title}
-- GENERATED by scripts/usda/make-stage1-migrations.mjs from data/usda/${csvName}. Do not edit by hand (a test compares this file with the generator output).
-- Values per 100 g. Carbohydrates are EU label style (USDA "by difference" minus fibre); unknown stays NULL, never 0.
-- Safe to run again: the unique key (source, source_id) turns a repeat into an update, never a duplicate.
-- It only adds or updates rows of this batch; the 76 foods that exist today are not touched (their ids and values stay).
-- The name of this file contains "_reference_data_" on purpose: scripts/restore-backup.sh runs such files again after a restore.
${extraNote}-- The whole batch can be removed with: delete from public.reference_foods where import_batch = '${batchId(batch)}'
-- (only as the database owner; nobody can write to this table through the API; this line is a comment, nothing is deleted here).

insert into public.reference_foods (
  ${cols},
  license, import_batch
)
select v.*, ${str(license)}, '${batchId(batch)}'::uuid
from (values
${items.map((x) => tuple(x, withComposition)).join(',\n')}
) as v (
  ${cols}
)
on conflict (source, source_id) do update set
  name = excluded.name, name_en = excluded.name_en, kcal_per100 = excluded.kcal_per100,
  protein_g_per100 = excluded.protein_g_per100, fat_g_per100 = excluded.fat_g_per100,
  carbs_g_per100 = excluded.carbs_g_per100, fiber_g_per100 = excluded.fiber_g_per100,
  sugar_g_per100 = excluded.sugar_g_per100, sat_fat_g_per100 = excluded.sat_fat_g_per100,
  salt_g_per100 = excluded.salt_g_per100, extra_nutrients = excluded.extra_nutrients,
  aliases = excluded.aliases, note = excluded.note, doubtful = excluded.doubtful,
  carbs_by_difference_g_per100 = excluded.carbs_by_difference_g_per100, energy_field = excluded.energy_field,
  source_version = excluded.source_version, source_url = excluded.source_url, license = excluded.license,
  import_batch = excluded.import_batch,
  prep = excluded.prep, data_type = excluded.data_type, food_group = excluded.food_group, common = excluded.common,
  name_reviewed = excluded.name_reviewed, composition = ${withComposition ? 'excluded.composition' : 'null'};
`;
}

const out = [];
const size = Math.ceil(stage1.length / BATCHES);
for (let b = 0; b < BATCHES; b++) {
  const items = stage1.slice(b * size, (b + 1) * size);
  const nn = String(b + 1).padStart(2, '0');
  out.push({
    name: `${STAMP}${String(b).padStart(2, '0')}_reference_data_stage1_${nn}.sql`,
    sql: file(`${items.length} USDA foods (batch ${b + 1} of ${BATCHES}; FoodData Central: Foundation, SR Legacy, FNDDS) with Lithuanian names, preparation method and food group.`,
      'stage1-foods.csv', b + 1, items, LICENSE_USDA, false, ''),
  });
}
out.push({
  name: `${STAMP}${String(BATCHES).padStart(2, '0')}_reference_data_stage1_composed.sql`,
  sql: file(`${composed.length} Lithuanian dishes made as recipes from USDA ingredients (data_type 'composed', source_id LT-...).`,
    'composed.csv', BATCHES + 1, composed, LICENSE_COMPOSED, true,
    '-- They are estimates, not measurements: the app never shows a composed dish as "Patikrinta" (see 20270109091000_composed_estimated_cap.sql).\n'),
});

let differs = 0;
for (const f of out) {
  const path = resolve(dir, f.name);
  if (process.argv.includes('--check')) {
    if (!existsSync(path) || readFileSync(path, 'utf8') !== f.sql) {
      console.error(`${f.name} differs from the CSV: run node scripts/usda/make-stage1-migrations.mjs`);
      differs++;
    }
  } else {
    writeFileSync(path, f.sql);
    console.log(`${f.name}: ${f.sql.length} bytes`);
  }
}
if (process.argv.includes('--check')) process.exit(differs ? 1 : 0);
console.log(`${stage1.length} USDA foods in ${BATCHES} files + ${composed.length} composed dishes`);
