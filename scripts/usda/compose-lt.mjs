// Lithuanian dishes composed from USDA ingredients (task 1.9, PR 2). The recipes are in src/domain/lt-dishes.ts, the arithmetic is
// the existing recipe calculation (src/domain/recipe.ts). Reads the USDA values of the ingredients from data/usda/foods.csv (the 76
// existing foods) and data/usda/stage1-foods.csv (run select-stage1.mjs first) and writes
//   data/usda/composed.csv, data/usda/composed-items.csv, data/usda/composed-assumptions.md
// Usage: node scripts/usda/compose-lt.mjs   (no USDA download needed)
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseCsv, toCsv, checkName, foldName } from '../../src/domain/usda-stage1.ts';
import { checkNumbers } from '../../src/domain/label-check.ts';
import { DISHES, composeDish, compositionJson, LICENSE_TEXT } from '../../src/domain/lt-dishes.ts';

const root = resolve(import.meta.dirname, '..', '..');
const d = (f) => resolve(root, 'data/usda', f);
const num = (s) => (s === '' || s === undefined ? null : Number(s));
const foods = new Map();
const names = new Map();
for (const f of ['foods.csv', 'stage1-foods.csv']) {
  for (const r of parseCsv(readFileSync(d(f), 'utf8'))) {
    foods.set(Number(r.fdc_id), { row: r, per100: { kcal: num(r.kcal), protein_g: num(r.protein_g), fat_g: num(r.fat_g), carbs_g: num(r.carbs_g_eu), fiber_g: num(r.fiber_g), sugar_g: num(r.sugar_g), sat_fat_g: num(r.sat_fat_g), salt_g: num(r.salt_g) } });
    names.set(foldName(r.lt_name), r.fdc_id);
  }
}
const lookup = (fdc) => foods.get(fdc)?.per100;
const KEYS = ['kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'salt_g'];
const problems = [];
const rows = [];
const itemRows = [];
const seen = new Set();
for (const dish of DISHES) {
  const c = composeDish(dish, lookup);
  const v = c.per100;
  if (seen.has(dish.slug)) problems.push(`${dish.slug}: duplicate slug`);
  seen.add(dish.slug);
  for (const i of checkName(dish.lt_name)) problems.push(`${dish.slug}: ${i.text}`);
  if (names.has(foldName(dish.lt_name))) problems.push(`${dish.slug}: name already used by ${names.get(foldName(dish.lt_name))}`);
  names.set(foldName(dish.lt_name), dish.slug);
  const issues = checkNumbers({ kcal: v.kcal, protein: v.protein_g, fat: v.fat_g, carbs: v.carbs_g, fiber: v.fiber_g, sugar: v.sugar_g, satFat: v.sat_fat_g }, { amount: 100, unit: 'g' });
  for (const i of issues) problems.push(`${dish.slug}: ${i.kind} ${JSON.stringify(i)}`);
  const comp = compositionJson(dish);
  if (comp.length > 4000) problems.push(`${dish.slug}: composition longer than 4000`);
  rows.push([dish.slug, dish.lt_name, dish.aliases, ...KEYS.map((k) => v[k]), KEYS.filter((k) => v[k] !== null).length, 'composed', 'composed', LICENSE_TEXT, dish.food_group, dish.prep, dish.common, true, c.totalG, c.finalWeightG, dish.yieldFactor, comp]);
  for (const it of dish.items) {
    const f = foods.get(it.fdc);
    itemRows.push([dish.slug, it.fdc, f.row.lt_name, it.grams]);
  }
}
writeFileSync(d('composed.csv'), toCsv(['source_id', 'lt_name', 'aliases', ...KEYS, 'known_values', 'source', 'data_type', 'license', 'food_group', 'prep', 'common', 'estimated', 'recipe_total_g', 'final_weight_g', 'yield_factor', 'composition'], rows));
writeFileSync(d('composed-items.csv'), toCsv(['source_id', 'ingredient_fdc_id', 'ingredient_lt_name', 'grams'], itemRows));

const md = `# Lietuviški patiekalai, sudaryti iš USDA ingredientų (1.9 PR 2)

Sugeneruota \`scripts/usda/compose-lt.mjs\` iš \`src/domain/lt-dishes.ts\`. Nekeiskite ranka.

**Tai tipinių naminių receptų ĮVERČIAI, ne matavimai.** Kiekiai yra prielaidos. Kiekvienas patiekalas turi duomenų tipą \`composed\` ir turi būti rodomas kaip įvertis („Įvertinta“), niekada kaip patikrintas produktas. Ingredientų vertės yra iš USDA FoodData Central (CC0 1.0), skaičiuojama esama receptų skaičiavimo funkcija (\`recipeNutrition\`). Jei kurio nors ingrediento vertė nežinoma, patiekalo ta vertė yra nežinoma (null), ne mažesnis skaičius.

## Bendros prielaidos

- Ingredientų kiekiai yra visam receptui (gramais, kaip surašyta), jų sumą papildo pridėtas vanduo (be maistinių verčių). Galutinis patiekalo svoris = (ingredientai + vanduo) x išeigos koeficientas. Kepant ar troškinant koeficientas mažesnis už 1 (išgaruoja vanduo), virinant apie 1.
- Į kepamus patiekalus įskaičiuotas tik aliejus, kuris susigeria. Aliejus, likęs keptuvėje, neskaičiuojamas.
- Druska įskaičiuota. Prieskoniai, žolelės, česnakas, mielės, kmynai ir raugas nevertinti.
- Patiekalai patiekiami be padažų ir be grietinės, jei nenurodyta kitaip.
- Į patiekalo pavadinimą neįtraukti prekių ženklai, o paruošimo būdas parašytas po kablelio.

## Patiekalai

${DISHES.map((x) => {
  const c = composeDish(x, lookup);
  return `### ${x.lt_name}\n\n- source_id: \`${x.slug}\`, išeiga ${x.yieldFactor}, galutinis svoris ${c.finalWeightG} g (receptas ${c.totalG} g), ${c.per100.kcal} kcal / 100 g\n- Ingredientai: ${x.items.map((i) => `${foods.get(i.fdc).row.lt_name} ${i.grams} g`).join(', ')}${x.waterG ? `, vanduo ${x.waterG} g` : ''}\n- Prielaidos: ${x.assumptions}\n`;
}).join('\n')}`;
writeFileSync(d('composed-assumptions.md'), md);
console.log(`${rows.length} dishes composed`);
for (const p of problems) console.log(`  PROBLEM ${p}`);
process.exit(problems.length ? 1 : 0);
