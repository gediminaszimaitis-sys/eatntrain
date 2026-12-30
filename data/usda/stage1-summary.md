# 1.9 PR 2: 1 etapo atranka (sugeneruota `scripts/usda/select-stage1.mjs`)

Nekeiskite ranka: failas perrašomas paleidus scenarijų. Šaltiniai ir licencija: `data/usda/SOURCES.md`.

| Rodiklis | Kiekis |
| --- | --- |
| Atrinkta (`stage1-foods.csv`) | 762 |
| Atmesta tikrinant (`stage1-rejected.csv`) | 22 (iš jų nepatikrintų: 0) |
| Atidėta: gėrimai (`deferred.csv`), reikia ml vieneto | 29 |
| Sudaryti lietuviški patiekalai (`composed.csv`) | 32 |
| Į dažnų sąrašą siūloma (`common`, riba 300) | 171 |
| Su abejotinu paruošimo būdu (`prep_doubt`) | 240 |
| Su abejotinu lietuvišku pavadinimu (`name_doubt`), dar nepatikrintu | 17 |
| Savininko patikrinti pavadinimai (`name_reviewed`) | 55 (iš 55 išsiųstų) |
| Su nežinomomis vertėmis (null), ne visos 8 žinomos | 94 |
| Priimtos išimtys (`stage1-review.csv`) | 5 |

## Pagal duomenų rinkinį

| Rinkinys | Kiekis |
| --- | --- |
| SR Legacy 2018-04 | 620 |
| FNDDS 2021-2023 | 120 |
| Foundation 2026-10-29 | 22 |

## Pagal paruošimo būdą (`prep`)

| prep | Kiekis |
| --- | --- |
| processed | 195 |
| unknown | 153 |
| raw | 82 |
| baked | 81 |
| boiled | 64 |
| asis | 57 |
| pan_fried | 38 |
| dry | 32 |
| cured | 21 |
| stewed | 15 |
| grilled | 9 |
| deep_fried | 8 |
| breaded_fried | 7 |

## Pagal maisto grupę (`food_group`)

| Grupė | Kiekis |
| --- | --- |
| žuvis ir jūros gėrybės | 82 |
| daržovės | 77 |
| mėsa | 61 |
| pieno produktai | 60 |
| saldumynai ir užkandžiai | 57 |
| grūdai ir kruopos | 48 |
| patiekalai | 45 |
| greitas maistas | 44 |
| mėsos gaminiai | 39 |
| paukštiena | 39 |
| padažai | 37 |
| vaisiai ir uogos | 37 |
| duona ir kepiniai | 35 |
| bulvės | 25 |
| riešutai ir sėklos | 22 |
| ankštiniai | 17 |
| sriubos | 16 |
| aliejai ir riebalai | 11 |
| kiaušiniai | 10 |

## Rankinis paruošimo būdo patikslinimas

Eilučių, kuriose peržiūrėta reikšmė skiriasi nuo taisyklės ar taisyklė abejojo: 246 (taisyklės: `src/domain/usda-prep.ts`).
