# Šaltiniai ir licencija: USDA FoodData Central

## Licencija (patikrinta 2026-12-29)

Šaltinis: oficialus FoodData Central API vadovas, skyrius „Licensing“: <https://fdc.nal.usda.gov/api-guide>

> „USDA FoodData Central data are in the public domain and they are not copyrighted. They are published under CC0 1.0 Universal (CC0 1.0) No permission is needed for their use, but we request that users list FoodData Central as the source of the data“

Licencijos tekstas: <https://creativecommons.org/publicdomain/zero/1.0/>. Duomenų parsisiuntimo puslapis: <https://fdc.nal.usda.gov/download-datasets>.

Išvada: duomenis galima naudoti, kopijuoti ir keisti be leidimo, įskaitant komerciškai. USDA prašo nurodyti šaltinį, todėl jis nurodomas kiekviename įraše (žr. žemiau) ir programoje.

## Naudojami duomenų rinkiniai

| Rinkinys | Versija | Failas (parsisiųstas už git ribų) | `data_type` |
| --- | --- | --- | --- |
| Foundation Foods | 2026-10 (failas 2026-10-29) | `FoodData_Central_foundation_food_json_2026-10-29.zip` | `foundation` |
| SR Legacy | 2018-04 (galutinė, daugiau neatnaujinama) | `FoodData_Central_sr_legacy_food_json_2018-04.zip` | `sr_legacy` |
| FNDDS (Survey Foods) | 2021-2023 (leidimas 2024-10) | `FoodData_Central_survey_food_json_2024-10-31.zip` | `fndds` |

Atsisiuntimo adresas: `https://fdc.nal.usda.gov/fdc-datasets/<failo vardas>`. Pilni failai į git nededami. Į git patenka tik atrinktos eilutės su `fdc_id`, rinkiniu ir versija, todėl kiekvieną skaičių galima atsekti iki USDA.

Pirmenybė vienam produktui: Foundation, tada SR Legacy; mišriems patiekalams: FNDDS.

## Siūlomas cituoti tekstas

U.S. Department of Agriculture, Agricultural Research Service. FoodData Central, 2019. fdc.nal.usda.gov. Pastaba: leidimų numeriai ir metai keičiasi išleidus naujas versijas.

## Kaip pildomi `reference_foods` laukai

| Laukas | Reikšmė |
| --- | --- |
| `source` | `usda` (visi įrašai, taip pat sudaryti patiekalai; žr. `docs/SPRENDIMAI.md`) |
| `source_id` | USDA `fdc_id` (sudaryti patiekalai: `LT-<pavadinimas>`) |
| `source_url` | `https://fdc.nal.usda.gov/food-details/<fdc_id>/nutrients` |
| `source_version` | `Foundation 2026-10-29`, `SR Legacy 2018-04`, `FNDDS 2021-2023` (kaip `stage1-foods.csv` stulpelis `source_version`) |
| `license` | `CC0 1.0 (USDA FoodData Central, public domain)` (esami 76 ir naujieji); sudarytiems patiekalams: `sudaryta iš USDA ingredientų (CC0 1.0)` |
| `data_type` | `foundation`, `sr_legacy`, `fndds` arba `composed` |

Open Food Facts į šį importą NEįeina: jie lieka atskiroje lentelėje su savo šaltiniu ir licencija (CLAUDE.md).

## Failai

- `stage1-curated.csv` – ranka sudarytas atrankos sąrašas (įvestis), su lietuviškais pavadinimais.
- `stage1-selection.csv`, `stage1-foods.csv`, `stage1-rejected.csv`, `deferred.csv`, `stage1-summary.md` – sugeneruoja `scripts/usda/select-stage1.mjs`.
- `stage1-review.csv`, `stage1-name-doubts.csv` – ranka tikrintos išimtys ir abejotinų pavadinimų priežastys; `stage1-name-review.csv` – abejotini pavadinimai savininkui.
- `composed.csv`, `composed-items.csv`, `composed-assumptions.md` – sugeneruoja `scripts/usda/compose-lt.mjs` iš `src/domain/lt-dishes.ts`.
- `supabase/migrations/20270109*_reference_data_stage1_*.sql` – 1.9 PR 3 duomenų migracijos, sugeneruoja `scripts/usda/make-stage1-migrations.mjs` iš `stage1-foods.csv` ir `composed.csv` (nekeiskite ranka). `stage1-name-doubts.csv` stulpelis `owner_name` – savininko priimti pavadinimai (55).
