/** Made-up USDA-like rows for the end-to-end tests (not real data, only the shape of the real table). */
type Row = Record<string, unknown>;

const base = { source: 'usda', doubtful: false, source_version: 'SR Legacy 2018-04', note: null };
const mk = (id: number, name: string, v: Partial<Row>): Row => ({
  id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  ...base,
  kcal_per100: '100.0', protein_g_per100: '10.000', fat_g_per100: '5.000', carbs_g_per100: '3.000',
  fiber_g_per100: null, sugar_g_per100: '1.000', sat_fat_g_per100: '2.000', salt_g_per100: '0.100',
  ...v,
  name,
});

export const FAKE_FOODS: Row[] = [
  mk(1, 'Kiaušinis', { kcal_per100: '155.0', protein_g_per100: '12.600', fat_g_per100: '10.600', carbs_g_per100: '1.100', fiber_g_per100: '0.000', note: 'Virtas kietai.' }),
  mk(2, 'Kiaušinio baltymas', { kcal_per100: '52.0', protein_g_per100: '10.900', fat_g_per100: '0.170', carbs_g_per100: '0.730', sugar_g_per100: '0.710', sat_fat_g_per100: '0.050', salt_g_per100: null }),
  mk(3, 'Vištienos krūtinėlė, kepta orkaitėje', { kcal_per100: '165.0', protein_g_per100: '31.000', fat_g_per100: '3.570', carbs_g_per100: '0.000', fiber_g_per100: '0.000', sugar_g_per100: '0.000' }),
  mk(4, 'Krevetės, virtos', { kcal_per100: '99.0', protein_g_per100: '24.000', fat_g_per100: '0.280', sat_fat_g_per100: '0.100', carbs_g_per100: null, sugar_g_per100: null, note: 'Angliavandenių kiekis nežinomas.' }),
  mk(5, 'Duona, viso grūdo (kvietinė)', { kcal_per100: '252.0', protein_g_per100: '12.400', fat_g_per100: '3.500', carbs_g_per100: '36.700', fiber_g_per100: '6.000', doubtful: true, note: 'Tikslesnės vertės – jūsų produkto etiketėje.' }),
  mk(6, 'Senas atsakymas', {}),
  mk(7, 'Ryžiai, sausi', { kcal_per100: '365.0', protein_g_per100: '7.000', fat_g_per100: '0.700', sat_fat_g_per100: '0.200', carbs_g_per100: '80.000' }),
  mk(8, 'Ryžiai, virti', { kcal_per100: '130.0', protein_g_per100: '2.700', fat_g_per100: '0.300', sat_fat_g_per100: '0.100', carbs_g_per100: '28.000' }),
  mk(9, 'Rapsų aliejus', { kcal_per100: '884.0', protein_g_per100: '0.000', fat_g_per100: '100.000', sat_fat_g_per100: '7.000', carbs_g_per100: '0.000', sugar_g_per100: null }),
];

/** Made-up extreme rows for the "big numbers fit" screens (ui2b: a long name and a big energy value). Still possible numbers: 98 g of 100 g, 880 kcal. */
export const FAKE_BIG_ENERGY_VALUES: Row = { kcal_per100: '880.0', protein_g_per100: '2.000', fat_g_per100: '90.000', carbs_g_per100: '6.000', sat_fat_g_per100: '12.000', sugar_g_per100: '1.000' };
/** A made-up own product for the widest "kcal + B / R / A" line (macro-line.spec): a rice and nut mix, 99 g of 100 g. */
export const FAKE_WIDE_OWN_VALUES: Row = { kcal_per100: '754.0', protein_g_per100: '12.500', fat_g_per100: '71.500', carbs_g_per100: '15.000' };

export const FAKE_FOOD_ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const fold = (t: string) => t.toLowerCase().replace(/[ąčęėįšųūž]/g, (c) => 'aceeisuuz'['ąčęėįšųūž'.indexOf(c)]);

/** Like the real search function: every word must appear, names that start with the query come first. */
export function fakeSearch(q: string): Row[] {
  const words = fold(q.trim()).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  return FAKE_FOODS.filter((f) => {
    const name = fold(String(f.name));
    return words.every((w) => name.includes(w));
  }).sort((a, b) => Number(fold(String(b.name)).startsWith(fold(q.trim()))) - Number(fold(String(a.name)).startsWith(fold(q.trim()))));
}
