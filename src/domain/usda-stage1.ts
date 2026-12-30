// Stage 1 of the product base growth (task 1.9): from the hand-curated list of USDA foods to the rows that PR 3 will turn
// into data migrations. Pure and self-contained (erasable TypeScript only): scripts/usda/select-stage1.mjs reads the files,
// calls these functions and writes the CSVs; the tests call them with a small made-up fixture.
//
// Rules (docs/SPRENDIMAI.md, 1.9 PR 2):
//  - the list of foods is an explicit curated list (data/usda/stage1-curated.csv); the code adds the rules: drinks and other
//    liquids are not imported (reference_foods has no ml basis) and go to deferred.csv; a food must have kcal, protein, fat and
//    carbohydrate (the other values may be unknown = null, never 0); prep comes from usda-prep.ts, a doubt needs a reviewed
//    override; Lithuanian names are checked; every value passes the label-check rules of the app.
//  - NOTHING is fixed or dropped silently: a row that fails goes to the rejected list with the reason. A failure that nobody
//    has looked at (not in stage1-review.csv) makes the script exit with an error.
import { convertUsdaFood, type UsdaAmounts, type UsdaConversion } from './usda-import.ts';
import { checkNumbers } from './label-check.ts';
import { detectPrep, PREP_VALUES, type Prep } from './usda-prep.ts';
import { foldText } from './search.ts';

// ---------------------------------------------------------------------------------------------------------------------
// CSV (semicolon separated, no quotes: no cell may contain ';' or a line break; checked on write)

export type CsvRow = Record<string, string>;

export function parseCsv(text: string): CsvRow[] {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
  if (lines.length === 0) return [];
  const head = lines[0]!.split(';');
  return lines.slice(1).map((l, n) => {
    const cells = l.split(';');
    if (cells.length !== head.length) throw new Error(`CSV line ${n + 2}: ${cells.length} cells, expected ${head.length}`);
    return Object.fromEntries(head.map((h, i) => [h, cells[i]!]));
  });
}

export function toCsv(head: readonly string[], rows: readonly (readonly (string | number | boolean | null | undefined)[])[]): string {
  const cell = (v: string | number | boolean | null | undefined): string => {
    const s = v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v);
    if (/[;\n\r]/.test(s)) throw new Error(`CSV cell with ';' or a line break: ${s}`);
    return s;
  };
  return `${[head.join(';'), ...rows.map((r) => r.map(cell).join(';'))].join('\n')}\n`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Names

export const NAME_MAX = 200;
/** English words and USDA jargon that must not be left in a Lithuanian name. Compared as whole words, lower case. */
export const ENGLISH_STOPWORDS = [
  'raw', 'cooked', 'boiled', 'fried', 'baked', 'roasted', 'grilled', 'with', 'without', 'and', 'the', 'from', 'made', 'dry', 'whole',
  'lean', 'meat', 'canned', 'sauce', 'salad', 'soup', 'chicken', 'beef', 'pork', 'turkey', 'milk', 'cream', 'egg', 'eggs', 'nfs', 'ns',
  'as', 'to', 'type', 'style', 'fast', 'food', 'restaurant', 'home', 'recipe', 'prepared', 'plain', 'regular', 'sandwich', 'burger',
  'dog', 'corn', 'club', 'roll', 'rolls', 'ready', 'frozen', 'fresh', 'sweet', 'sour', 'red', 'white', 'green', 'black', 'cheese',
  'bread', 'butter', 'potato', 'potatoes', 'rice', 'fish', 'shrimp', 'ham', 'bacon', 'pie', 'cake', 'cookie', 'cookies',
] as const;
/** Words that look English but are accepted in Lithuanian names (loan words and names of dishes). */
export const ACCEPTED_LOAN_WORDS = ['pesto', 'tofu', 'tempe', 'miso', 'natto', 'pita', 'naan', 'brie', 'blt', 'wrap', 'chow', 'mein'] as const;

export type NameIssue = { kind: 'name-empty' | 'name-long' | 'name-english' | 'name-jargon' | 'name-chars'; text: string };

/** Per-name rules: non-empty, at most 200 characters, no English words left, no USDA jargon, no ';' or line break. */
export function checkName(name: string): NameIssue[] {
  const out: NameIssue[] = [];
  const t = name.trim();
  if (t === '') return [{ kind: 'name-empty', text: 'tuščias pavadinimas' }];
  if (t.length > NAME_MAX) out.push({ kind: 'name-long', text: `pavadinimas ilgesnis nei ${NAME_MAX} ženklų` });
  if (/[;\n\r\t]/.test(name)) out.push({ kind: 'name-chars', text: 'pavadinime negali būti „;“ ar eilutės lūžio' });
  const words = t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (const w of words) {
    if (/^(nfs|ns)$/.test(w)) out.push({ kind: 'name-jargon', text: `USDA žargonas „${w.toUpperCase()}“` });
    else if ((ENGLISH_STOPWORDS as readonly string[]).includes(w) && !(ACCEPTED_LOAN_WORDS as readonly string[]).includes(w)) out.push({ kind: 'name-english', text: `angliškas žodis „${w}“` });
  }
  return out;
}

export const foldName = (name: string): string => foldText(name).replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------------------------------------------------
// Quality of the numbers

export type QualityIssue = { kind: string; text: string };

/** USDA nutrient ids that mean energy (kcal). */
const ENERGY_IDS = [1008, 2048, 2047];
/** The database accepts sugar above carbohydrate and saturates above fat by this much (per100_valid). */
const DB_PART_SLACK = 0.5;

/**
 * Checks one converted food. `amounts` are the USDA numbers by nutrient id (so "was it missing?" can be told from "was it 0?").
 * Uses the rules of the label check of the app (src/domain/label-check.ts) on the per 100 g values: the sum of protein + fat +
 * carbohydrate (+ fibre) over 100 g, sugar over carbohydrate, saturates over fat, energy against the macros (4 / 9 / 4, fibre 2).
 * The values are NEVER changed here.
 */
export function checkQuality(amounts: UsdaAmounts, c: UsdaConversion): QualityIssue[] {
  const out: QualityIssue[] = c.issues.map((text) => ({ kind: 'conversion', text }));
  const v = c.values;
  for (const [k, name] of [['kcal', 'energija'], ['protein', 'baltymai'], ['fat', 'riebalai'], ['carbs', 'angliavandeniai']] as const) {
    if (v[k] === null) out.push({ kind: 'missing-core', text: `nežinoma vertė: ${name}` });
  }
  // unknown must stay null: a 0 is only right when USDA gave a number
  const nz: [boolean, string][] = [
    [v.kcal === 0 && ENERGY_IDS.every((id) => typeof amounts[id] !== 'number'), 'kcal'],
    [v.protein === 0 && typeof amounts[1003] !== 'number', 'baltymai'],
    [v.fat === 0 && typeof amounts[1004] !== 'number' && typeof amounts[1085] !== 'number', 'riebalai'],
    [v.fiber === 0 && typeof amounts[1079] !== 'number' && typeof amounts[2033] !== 'number', 'skaidulos'],
    [v.sugar === 0 && typeof amounts[2000] !== 'number' && typeof amounts[1063] !== 'number', 'cukrūs'],
    [v.satFat === 0 && typeof amounts[1258] !== 'number', 'sočiosios'],
    [v.salt === 0 && typeof amounts[1093] !== 'number', 'druska'],
  ];
  for (const [bad, name] of nz) if (bad) out.push({ kind: 'null-as-zero', text: `nežinoma vertė pavirto 0: ${name}` });
  const r = checkNumbers({ kcal: v.kcal, protein: v.protein, fat: v.fat, carbs: v.carbs, fiber: v.fiber, sugar: v.sugar, satFat: v.satFat }, { amount: 100, unit: 'g' });
  for (const i of r) {
    if (i.kind === 'macros-over-limit') out.push({ kind: i.kind, text: `baltymai + riebalai + angliavandeniai + skaidulos = ${i.sum} g / 100 g` });
    // the label check allows 0,1 g (printed rounding); USDA values are measured sums and the database allows 0,5 g (per100_valid): the same here
    else if (i.kind === 'sugar-over-carbs') { if ((v.sugar ?? 0) - (v.carbs ?? 0) > DB_PART_SLACK) out.push({ kind: i.kind, text: `cukrūs ${v.sugar} g didesni už angliavandenius ${v.carbs} g` }); }
    else if (i.kind === 'sat-over-fat') { if ((v.satFat ?? 0) - (v.fat ?? 0) > DB_PART_SLACK) out.push({ kind: i.kind, text: `sočiosios ${v.satFat} g didesnės už riebalus ${v.fat} g` }); }
    else if (i.kind === 'energy-macros') out.push({ kind: i.kind, text: `kcal ${i.kcal} nesutampa su makroelementais (tikėtina ${i.expectedLow}–${i.expectedHigh})` });
  }
  // water + the macros cannot weigh more than the food (water 1051, carbohydrate by difference already holds fibre)
  const water = typeof amounts[1051] === 'number' ? amounts[1051] : null;
  if (water !== null && v.protein !== null && v.fat !== null && c.carbsByDifference !== null && water + v.protein + v.fat + c.carbsByDifference > 101.5) {
    out.push({ kind: 'water-sum', text: `vanduo + baltymai + riebalai + angliavandeniai = ${Math.round((water + v.protein + v.fat + c.carbsByDifference) * 10) / 10} g / 100 g` });
  }
  if (v.kcal !== null && v.kcal > 900) out.push({ kind: 'extreme', text: `kcal ${v.kcal} per 100 g viršija 900` });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// The selection

export type Dataset = 'Foundation' | 'SR Legacy' | 'FNDDS';
export const DATA_TYPE: Record<Dataset, string> = { Foundation: 'foundation', 'SR Legacy': 'sr_legacy', FNDDS: 'fndds' };

export type UsdaFoodRaw = {
  fdcId: number;
  description: string;
  foodNutrients: { nutrient: { id: number }; amount?: number | null }[];
};
export type UsdaEntry = { dataset: Dataset; version: string; food: UsdaFoodRaw };

export type Curated = {
  fdc_id: string;
  lt_name: string;
  aliases: string;
  food_group: string;
  common: boolean;
  name_doubt: boolean;
  /** a person (the owner) decided the Lithuanian name */
  name_reviewed: boolean;
  /** reviewed prep override ('' = none) */
  prep: string;
  note: string;
};
export type Review = { fdc_id: string; decision: 'accept' | 'reject'; kind: string; reason: string };

export const DRINK_GROUP = 'gėrimai';
export const DEFERRED_REASON = 'needs ml basis for reference foods';
/** The most foods the AI list (`common`) may hold. */
export const COMMON_MAX = 300;

export function curatedFromCsv(rows: CsvRow[]): Curated[] {
  return rows.map((r) => ({
    fdc_id: r.fdc_id!, lt_name: r.lt_name!, aliases: r.aliases!, food_group: r.food_group!, common: r.common === '1',
    name_doubt: r.name_doubt === '1', name_reviewed: r.name_reviewed === '1', prep: r.prep!, note: r.note!,
  }));
}
export function reviewsFromCsv(rows: CsvRow[]): Review[] {
  return rows.map((r) => {
    if (r.decision !== 'accept' && r.decision !== 'reject') throw new Error(`stage1-review.csv ${r.fdc_id}: decision must be accept or reject`);
    return { fdc_id: r.fdc_id!, decision: r.decision, kind: r.kind!, reason: r.reason! };
  });
}

export type Stage1Row = {
  fdc_id: number;
  source: Dataset;
  source_version: string;
  usda_description: string;
  lt_name: string;
  aliases: string;
  food_group: string;
  data_type: string;
  prep: Prep;
  prep_doubt: boolean;
  prep_rule: string;
  prep_note: string;
  common: boolean;
  name_doubt: boolean;
  name_reviewed: boolean;
  conversion: UsdaConversion;
  known: number;
  /** accepted exceptions (issues that stage1-review.csv accepts, with the reason) */
  exception: string;
  reason: string;
};
export type Rejected = { fdc_id: string; dataset: string; description: string; lt_name: string; kinds: string[]; reason: string; acknowledged: boolean };
export type Deferred = { fdc_id: number; source: Dataset; description: string; lt_name: string; kcal: number | null; reason: string };

export type Stage1Input = {
  usda: Map<number, UsdaEntry>;
  curated: Curated[];
  reviews: Review[];
  /** fdc_id and selected_fdc_id of the 76 foods that are already in the base: they are never selected again */
  existingIds: ReadonlySet<string>;
  /** folded Lithuanian names of the 76 existing foods */
  existingNames: ReadonlySet<string>;
};
export type Stage1Output = {
  selected: Stage1Row[];
  rejected: Rejected[];
  deferred: Deferred[];
  /** rejected or failed rows nobody has looked at yet */
  unacknowledged: Rejected[];
  /** curated rows whose override prep differs from the rule (listed, not hidden) */
  prepOverrides: { fdc_id: string; description: string; rule: Prep; override: string; doubt: boolean }[];
};

const known = (c: UsdaConversion) => Object.values(c.values).filter((v) => v !== null).length;
const amountsOf = (f: UsdaFoodRaw): Record<number, number | null> => Object.fromEntries(f.foodNutrients.map((n) => [n.nutrient.id, n.amount ?? null]));

function reasonOf(group: string, e: UsdaEntry, common: boolean, note: string): string {
  const rule = e.dataset === 'FNDDS' ? 'mišrus patiekalas: FNDDS' : e.dataset === 'Foundation' ? 'vienas produktas: Foundation (pirmenybė)' : 'vienas produktas: SR Legacy';
  return [group, rule, common ? 'bendrai dažnas (common)' : '', note].filter(Boolean).join(' | ');
}

export function buildStage1(input: Stage1Input): Stage1Output {
  const out: Stage1Output = { selected: [], rejected: [], deferred: [], unacknowledged: [], prepOverrides: [] };
  const seenIds = new Set<string>();
  const seenNames = new Map<string, string>(); // folded name -> fdc_id
  for (const n of input.existingNames) seenNames.set(n, 'jau esantis produktas');
  const reviewsBy = new Map<string, Review[]>();
  for (const r of input.reviews) reviewsBy.set(r.fdc_id, [...(reviewsBy.get(r.fdc_id) ?? []), r]);

  for (const cur of input.curated) {
    if (seenIds.has(cur.fdc_id)) throw new Error(`duplicate fdc_id ${cur.fdc_id} in the curated list`);
    seenIds.add(cur.fdc_id);
    if (input.existingIds.has(cur.fdc_id)) throw new Error(`fdc_id ${cur.fdc_id} is one of the 76 existing foods and must not be selected again`);
    const entry = input.usda.get(Number(cur.fdc_id));
    if (!entry) throw new Error(`fdc_id ${cur.fdc_id} not found in the USDA files`);
    const f = entry.food;
    const amounts = amountsOf(f);
    const conv = convertUsdaFood(amounts);

    if (cur.food_group === DRINK_GROUP) {
      out.deferred.push({ fdc_id: f.fdcId, source: entry.dataset, description: f.description, lt_name: cur.lt_name, kcal: conv.values.kcal, reason: DEFERRED_REASON });
      continue;
    }

    const issues: { kind: string; text: string }[] = [];
    // prep
    const rule = detectPrep(f.description);
    let prep: Prep = rule.prep;
    let prepDoubt = rule.doubt;
    let prepNote = '';
    if (cur.prep !== '') {
      if (!(PREP_VALUES as readonly string[]).includes(cur.prep)) throw new Error(`fdc_id ${cur.fdc_id}: unknown prep override ${cur.prep}`);
      if (cur.prep !== rule.prep || rule.doubt) {
        out.prepOverrides.push({ fdc_id: cur.fdc_id, description: f.description, rule: rule.prep, override: cur.prep, doubt: rule.doubt });
        prepDoubt = true;
        prepNote = `taisyklė „${rule.rule}“ davė ${rule.prep}${rule.doubt ? ' (abejotina)' : ''}, peržiūrėta ranka: ${cur.prep}`;
      }
      prep = cur.prep as Prep;
    } else if (rule.doubt) {
      issues.push({ kind: 'prep-unreviewed', text: `paruošimo būdas abejotinas (taisyklė „${rule.rule}“ davė ${rule.prep}), reikia peržiūrėtos reikšmės` });
    }
    // names
    for (const i of checkName(cur.lt_name)) issues.push(i);
    const folded = foldName(cur.lt_name);
    const clash = seenNames.get(folded);
    if (clash) issues.push({ kind: 'name-duplicate', text: `pavadinimas sutampa su ${clash}` });
    // numbers
    for (const i of checkQuality(amounts, conv)) issues.push(i);

    // the owner-independent review list: an issue is "looked at" when stage1-review.csv has it (accept) or the whole food (reject)
    const myReviews = reviewsBy.get(cur.fdc_id) ?? [];
    const rejectAll = myReviews.find((r) => r.decision === 'reject');
    const open = issues.filter((i) => !myReviews.some((r) => r.decision === 'accept' && (r.kind === i.kind || r.kind === '*')));
    const accepted = issues.filter((i) => !open.includes(i));

    if (open.length > 0 || rejectAll) {
      const rej: Rejected = {
        fdc_id: cur.fdc_id, dataset: entry.dataset, description: f.description, lt_name: cur.lt_name,
        kinds: [...new Set(open.map((i) => i.kind))], reason: open.map((i) => i.text).join(' | ') || (rejectAll?.reason ?? ''),
        acknowledged: rejectAll !== undefined,
      };
      out.rejected.push(rej);
      if (!rej.acknowledged) out.unacknowledged.push(rej);
      continue;
    }
    seenNames.set(folded, cur.fdc_id);
    out.selected.push({
      fdc_id: f.fdcId, source: entry.dataset, source_version: entry.version, usda_description: f.description, lt_name: cur.lt_name.trim(),
      aliases: cur.aliases, food_group: cur.food_group, data_type: DATA_TYPE[entry.dataset], prep, prep_doubt: prepDoubt, prep_rule: rule.rule,
      prep_note: [prepNote, cur.note].filter(Boolean).join(' | '), common: cur.common, name_doubt: cur.name_doubt, name_reviewed: cur.name_reviewed, conversion: conv, known: known(conv),
      exception: accepted.map((i) => `${i.kind}: ${myReviews.find((r) => r.kind === i.kind || r.kind === '*')?.reason ?? ''}`).join(' | '),
      reason: reasonOf(cur.food_group, entry, cur.common, ''),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Output rows

/** foods.csv columns (data/usda/foods.csv) and the new ones of stage1-foods.csv. */
export const FOODS_COLUMNS = [
  'fdc_id', 'selected_fdc_id', 'source', 'source_version', 'usda_description', 'lt_name', 'aliases',
  'kcal', 'protein_g', 'fat_g', 'carbs_g_eu', 'fiber_g', 'sugar_g', 'sat_fat_g', 'salt_g', 'known_values',
  'carbs_by_difference_g', 'sodium_mg', 'energy_field', 'fat_field', 'fiber_field', 'sugar_field',
  'note', 'doubt', 'exception', 'replaced_description', 'replaced_known_values', 'kcal_change_pct', 'protein_change_pct', 'fat_change_pct', 'issues',
] as const;
export const STAGE1_NEW_COLUMNS = ['prep', 'prep_doubt', 'prep_note', 'data_type', 'food_group', 'common', 'name_doubt', 'name_reviewed'] as const;
export const STAGE1_FOODS_COLUMNS = [...FOODS_COLUMNS, ...STAGE1_NEW_COLUMNS] as const;

const FIELD_NAME: Record<number, string> = { 1008: 'Energy kcal (1008)', 2048: 'Atwater Specific (2048)', 2047: 'Atwater General (2047)', 1004: 'Total lipid (1004)', 1085: 'Total fat NLEA (1085)', 1079: 'Fiber (1079)', 2033: 'Fiber AOAC (2033)', 2000: 'Total Sugars (2000)', 1063: 'Sugars NLEA (1063)' };

export function foodsRow(r: Stage1Row): (string | number | boolean | null)[] {
  const c = r.conversion;
  const v = c.values;
  return [
    r.fdc_id, r.fdc_id, r.source, r.source_version, r.usda_description, r.lt_name, r.aliases,
    v.kcal, v.protein, v.fat, v.carbs, v.fiber, v.sugar, v.satFat, v.salt, r.known,
    c.carbsByDifference, c.sodiumMg, FIELD_NAME[c.fields.kcal ?? 0] ?? '', FIELD_NAME[c.fields.fat ?? 0] ?? '', FIELD_NAME[c.fields.fiber ?? 0] ?? '', FIELD_NAME[c.fields.sugar ?? 0] ?? '',
    '', '', r.exception, '', '', '', '', '', '',
    r.prep, r.prep_doubt, r.prep_note, r.data_type, r.food_group, r.common, r.name_doubt, r.name_reviewed,
  ];
}
