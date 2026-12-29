import { convertUsdaFood } from '../domain/usda-import';

describe('convertUsdaFood: energy', () => {
  it('prefers the kcal field, then Atwater Specific, then Atwater General', () => {
    expect(convertUsdaFood({ 1008: 100, 2048: 90, 2047: 80, 1005: 0 }).fields.kcal).toBe(1008);
    expect(convertUsdaFood({ 2048: 90, 2047: 80, 1005: 0 }).values.kcal).toBe(90);
    expect(convertUsdaFood({ 2047: 80, 1005: 0 }).fields.kcal).toBe(2047);
  });
  it('never turns kJ into kcal: without a kcal field the energy is unknown (null, not 0)', () => {
    const c = convertUsdaFood({ 1062: 418, 1005: 0 });
    expect(c.values.kcal).toBeNull();
    expect(c.fields.kcal).toBeNull();
  });
});

describe('convertUsdaFood: carbohydrates without fibre (EU label style)', () => {
  it('subtracts fibre from "by difference"', () => {
    const c = convertUsdaFood({ 1005: 68.7, 1079: 10.4 });
    expect(c.values.carbs).toBe(58.3);
    expect(c.values.fiber).toBe(10.4);
    expect(c.carbsByDifference).toBe(68.7);
    expect(c.issues).toEqual([]);
  });
  it('a small negative result (up to 0.5 g) is rounding and becomes 0', () => {
    expect(convertUsdaFood({ 1005: 1.0, 1079: 1.4 }).values.carbs).toBe(0);
    expect(convertUsdaFood({ 1005: -0.428 }).values.carbs).toBe(0);
  });
  it('a larger mismatch is not hidden: carbs stay null and the issue is listed', () => {
    const c = convertUsdaFood({ 1005: 2, 1079: 5 });
    expect(c.values.carbs).toBeNull();
    expect(c.issues.join()).toMatch(/viršija/);
    expect(convertUsdaFood({ 1005: -0.6 }).issues.length).toBe(1);
  });
  it('by difference = 0 means 0 even when fibre is unknown', () => {
    const c = convertUsdaFood({ 1005: 0 });
    expect(c.values.carbs).toBe(0);
    expect(c.values.fiber).toBeNull();
    expect(c.issues).toEqual([]);
  });
  it('another by-difference value with unknown fibre cannot be converted: null and an issue', () => {
    const c = convertUsdaFood({ 1005: 4.9 });
    expect(c.values.carbs).toBeNull();
    expect(c.issues.length).toBe(1);
  });
  it('unknown by-difference stays null; "by summation" alone is reported, not guessed', () => {
    expect(convertUsdaFood({}).values.carbs).toBeNull();
    const c = convertUsdaFood({ 1050: 12 });
    expect(c.values.carbs).toBeNull();
    expect(c.issues.length).toBe(1);
  });
  it('does not subtract with binary noise (0.3 - 0.1 is 0.2)', () => {
    expect(convertUsdaFood({ 1005: 0.3, 1079: 0.1 }).values.carbs).toBe(0.2);
  });
});

describe('convertUsdaFood: salt, sugar, fat fallbacks', () => {
  it('salt g = sodium mg * 2.5 / 1000; unknown sodium stays null, zero sodium is 0', () => {
    expect(convertUsdaFood({ 1093: 400, 1005: 0 }).values.salt).toBe(1);
    expect(convertUsdaFood({ 1093: 0, 1005: 0 }).values.salt).toBe(0);
    expect(convertUsdaFood({ 1005: 0 }).values.salt).toBeNull();
    expect(convertUsdaFood({ 1093: 1, 1005: 0 }).values.salt).toBe(0.003); // 0.0025 rounded to 3 places
  });
  it('uses the fallback fields for fat, fibre and sugar and says which', () => {
    const c = convertUsdaFood({ 1085: 5, 2033: 2, 1063: 3, 1005: 10 });
    expect(c.fields).toEqual({ kcal: null, fat: 1085, fiber: 2033, sugar: 1063 });
    expect(c.values).toMatchObject({ fat: 5, fiber: 2, sugar: 3, carbs: 8 });
  });
  it('a known 0 stays 0, never null', () => {
    const c = convertUsdaFood({ 1003: 0, 1004: 0, 1258: 0, 1005: 0, 1079: 0, 2000: 0 });
    expect(c.values).toMatchObject({ protein: 0, fat: 0, satFat: 0, carbs: 0, fiber: 0, sugar: 0 });
  });
});

describe('convertUsdaFood: database rules are reported, not repaired', () => {
  it('reports sugar above carbs + 0.5 without changing the value', () => {
    const c = convertUsdaFood({ 1005: 10, 1079: 4, 2000: 7 }); // carbs 6, sugar 7
    expect(c.values.sugar).toBe(7);
    expect(c.values.carbs).toBe(6);
    expect(c.issues.join()).toMatch(/Cukrus/);
  });
  it('accepts sugar up to carbs + 0.5', () => {
    expect(convertUsdaFood({ 1005: 10, 1079: 4, 2000: 6.5 }).issues).toEqual([]);
  });
  it('reports saturated fat above fat and a macro sum above 100.5 g', () => {
    expect(convertUsdaFood({ 1004: 5, 1258: 6, 1005: 0 }).issues.join()).toMatch(/Sočiosios/);
    expect(convertUsdaFood({ 1003: 50, 1004: 50, 1005: 5, 1079: 0 }).issues.join()).toMatch(/viršija 100,5/);
  });
});

describe('data/usda files', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require('node:path') as typeof import('node:path');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
  const root = path.join(__dirname, '..', '..');
  const text = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
  const table = (f: string) => {
    const [head, ...lines] = text(f).trim().split('\n');
    const cols = head.split(';');
    return lines.map((l) => Object.fromEntries(l.split(';').map((v, i) => [cols[i], v])) as Record<string, string>);
  };
  const foods = table('data/usda/foods.csv');
  const selection = table('data/usda/selection.csv');

  it('foods.csv holds exactly the selected foods, each once, with a source and a version', () => {
    expect(new Set(selection.map((r) => r.fdc_id)).size).toBe(selection.length);
    expect(foods.map((r) => r.selected_fdc_id)).toEqual(selection.map((r) => r.fdc_id));
    expect(new Set(foods.map((r) => r.fdc_id)).size).toBe(foods.length); // two choices never end on the same USDA food
    for (const r of foods) {
      expect(['Foundation', 'SR Legacy']).toContain(r.source);
      expect(r.source_version).toMatch(/^\d{4}-\d{2}(-\d{2})?$/);
      expect(r.issues).toBe('');
    }
  });

  it('the big USDA files are not in git', () => {
    // only chosen rows and notes (1.9 PR 2 added the stage 1 files); never a USDA download (.json / .zip) and nothing big
    const dir = path.join(root, 'data', 'usda');
    const files = fs.readdirSync(dir).sort();
    expect(files).toEqual([
      'SOURCES.md', 'composed-assumptions.md', 'composed-items.csv', 'composed.csv', 'deferred.csv', 'foods.csv', 'portions-selection.csv', 'portions.csv',
      'selection.csv', 'stage1-curated.csv', 'stage1-foods.csv', 'stage1-name-doubts.csv', 'stage1-name-review.csv', 'stage1-rejected.csv', 'stage1-review.csv',
      'stage1-selection.csv', 'stage1-summary.md',
    ]);
    for (const f of files) expect(fs.statSync(path.join(dir, f)).size).toBeLessThan(1_000_000);
  });

  it('the migration is exactly what the reviewed table gives (nothing edited by hand)', () => {
    const r = spawnSync('node', ['scripts/usda/make-migration.mjs', '--check'], { cwd: root, encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });

  it('the portions migration is exactly what the reviewed portions table gives', () => {
    const r = spawnSync('node', ['scripts/usda/make-portions-migration.mjs', '--check'], { cwd: root, encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });

  it('every portion is a USDA portion of a food in the table: traceable, positive grams, one label per food', () => {
    const portions = table('data/usda/portions.csv');
    const selection = table('data/usda/portions-selection.csv');
    const ids = new Set(foods.map((r) => r.fdc_id));
    expect(portions.length).toBe(selection.length);
    expect(portions.length).toBeGreaterThanOrEqual(15);
    expect(new Set(portions.map((p) => `${p.fdc_id}|${p.label}`)).size).toBe(portions.length);
    for (const p of portions) {
      expect(ids.has(p.fdc_id)).toBe(true);
      expect(Number(p.grams)).toBeGreaterThan(0);
      expect(p.usda_portion_id).toMatch(/^\d+$/);
      expect(p.usda_portion).not.toBe('');
      expect(p.source_version).toMatch(/^(SR Legacy|Foundation) /);
    }
    // the five groups the owner asked for are all there
    const has = (re: RegExp) => portions.some((p) => re.test(p.label));
    expect([has(/kiaušinis/), has(/bananas/), has(/obuolys/), has(/duonos riekė/), has(/valgomasis šaukštas/)]).toEqual([true, true, true, true, true]);
  });

  it('a replaced row is a whole SR Legacy row that knows more values, never a mix of two sources', () => {
    const replaced = foods.filter((r) => r.replaced_description !== '');
    expect(replaced.length).toBeGreaterThan(20);
    for (const r of replaced) {
      expect(r.source).toBe('SR Legacy');
      expect(Number(r.known_values)).toBeGreaterThan(Number(r.replaced_known_values));
      expect(r.fdc_id).not.toBe(r.selected_fdc_id);
    }
    // nothing that is still a Foundation row lacks values for which an SR Legacy row was offered
    for (const r of foods.filter((x) => x.source === 'Foundation')) {
      const alt = selection.find((s) => s.fdc_id === r.selected_fdc_id)?.alt_fdc_id;
      expect(alt === '' || Number(r.known_values) === 8).toBe(true);
    }
  });

  it('unknown stays null: carbs are empty only where fibre is unknown and by-difference is not 0', () => {
    const noCarbs = foods.filter((r) => r.carbs_g_eu === '');
    expect(noCarbs.map((r) => r.lt_name)).toEqual(['Krevetės, virtos']);
    expect(noCarbs[0].exception).not.toBe('');
    for (const r of foods.filter((x) => x.fiber_g === '' && x.carbs_g_eu !== '')) expect(Number(r.carbs_by_difference_g)).toBeLessThanOrEqual(0.5);
    for (const r of foods.filter((x) => x.kcal === '')) expect(r.energy_field).toBe('');
  });

  it('the review decisions are in: names, search words, one grape row', () => {
    const byName = (n: string) => foods.find((r) => r.lt_name === n);
    expect(byName('Kiaulienos nugarinė, žalia')?.aliases).not.toMatch(/išpjova/);
    expect(byName('Kiaulienos išpjova, žalia')?.aliases).not.toMatch(/nugarinė/);
    expect(byName('Jautienos kumpis, liesas, žalias')?.aliases).toMatch(/liesa jautiena/);
    expect(byName('Čederio sūris')?.aliases).toMatch(/čederis.*čedaras.*cheddar/);
    expect(byName('Migdolai, neskrudinti')).toBeDefined();
    expect(byName('Žemės riešutų sviestas')?.aliases).toMatch(/žemės riešutų kremas/);
    expect(foods.filter((r) => r.lt_name.startsWith('Vynuogės')).map((r) => r.lt_name)).toEqual(['Vynuogės']);
    for (const r of foods.filter((x) => /cooked, (roasted|dry heat)/i.test(x.usda_description))) expect(r.lt_name).toMatch(/kepta orkaitėje/);
    const all = foods.map((r) => `${r.lt_name} ${r.aliases}`).join(' ').toLowerCase();
    for (const gone of ['humusas', 'pupos', 'kotletas', 'sumuštinis', 'pienas 2,5', 'pienas 2.5']) expect(all).not.toContain(gone);
    expect(byName('Avižų košė, virta vandenyje')?.note).toBe('Be druskos.');
    expect(byName('Svogūnas')).toBeDefined();
    expect(foods.find((r) => r.lt_name === 'Apelsinas')?.aliases).not.toMatch(/oranžas/);
    expect(byName('Kiaušinis (visas), žalias')?.note).toBe('');
    for (const n of ['Avižiniai dribsniai, sausi', 'Menkė, žalia', 'Bananas', 'Kopūstas baltagūžis']) expect(byName(n)?.doubt).toBe('');
    expect(foods.map((r) => r.doubt).join('')).not.toMatch(/ ,|,{2}|, {2}/);
    expect(text('data/usda/selection.csv')).not.toMatch(/,  /);
  });

  it('notes shown in the app are short, for the person, and free of internal words (the internal ones stay in the CSV)', () => {
    const banned = /abejoju|nežinau|savinink|null|usda/i;
    const noted = foods.filter((r) => r.note !== '');
    expect(noted.length).toBeGreaterThan(20);
    for (const r of noted) {
      expect(r.note).not.toMatch(banned);
      expect(r.note.length).toBeLessThanOrEqual(80);
      expect(r.note).toMatch(/^[A-ZĄČĘĖĮŠŲŪŽ].*[.]$/); // a sentence
      expect(r.note).not.toMatch(/  |\s,/);
    }
    // the exact texts the owner asked for
    const note = (n: string) => foods.find((r) => r.lt_name === n)?.note;
    expect(note('Vištienos krūtinėlė, kepta orkaitėje')).toBe('Be pridėto riebalo.');
    expect(note('Jautienos faršas (apie 10 % riebumo), keptas keptuvėje')).toBe('Paplotėlis, keptas keptuvėje be pridėto riebalo.');
    expect(note('Kiaulienos sprandinė, žalia')).toBe('Artimiausias atitikmuo, riebumas gali skirtis.');
    expect(note('Tunas konservuotas (nusunktas)')).toBe('Vandenyje, nusunktas.');
    expect(note('Silkė, žalia')).toBe('Žalia. Sūdyta ar marinuota turi daugiau druskos.');
    expect(note('Krevetės, virtos')).toBe('Angliavandenių kiekis nežinomas.');
    expect(note('Pienas 2 % riebumo')).toBe('Kito riebumo pieną kurkite pagal etiketę.');
    expect(note('Mocarela (viso pieno)')).toBe('Šviežia mocarela gali būti mažiau kaloringa.');
    for (const n of ['Čederio sūris', 'Goudos sūris (kietasis sūris)', 'Duona, viso grūdo (kvietinė)']) expect(note(n)).toBe('Tikslesnės vertės – jūsų produkto etiketėje.');
    expect(note('Grietinė (apie 19 % riebumo)')).toBe('Apie 19 % riebumo. Kito riebumo kurkite pagal etiketę.');
    for (const n of ['Pupelės raudonosios, virtos', 'Salotos, lapinės (žalios)', 'Saulėgrąžų aliejus']) expect(note(n)).toBe('');
    // and the database gets exactly these texts (nothing from the internal columns)
    const sql = text('supabase/migrations/20261219090100_usda_reference_data_1.sql');
    expect(sql).not.toMatch(/Abejoju|nežinau|savinink|savininko/i);
  });

  it('the search folding in the database (migration) is the same as foldText in the app', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { foldText } = require('../domain/search') as typeof import('../domain/search');
    const sql = text('supabase/migrations/20261219090000_usda_reference_schema.sql');
    const m = /translate\(t, '([^']+)', '([^']+)'\)/.exec(sql);
    expect(m).not.toBeNull();
    const [, from, to] = m as RegExpExecArray;
    expect([...from].length).toBe([...to].length);
    const sample = 'Kiaušinis ČĘĖĮŠŲŪŽ ąčęėįšųūž Žemės riešutų KREMAS';
    const viaSql = [...sample].map((ch) => { const i = [...from].indexOf(ch); return i >= 0 ? [...to][i] : ch; }).join('').toLowerCase();
    expect(viaSql).toBe(foldText(sample));
  });
});
