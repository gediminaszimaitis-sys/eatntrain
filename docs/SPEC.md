# EAT specifikacija ir įgyvendinimo planas

Versija: 2026-12-16

## Sprendimas trumpai

EAT kuriama kaip naršyklės programa, kurią programuoja Claude Code agentas. Ji veikia kompiuteryje, Android ir iPhone naršyklėse, o tas pats kodas vėliau tinka ir programėlėms.

- **Programa:** Expo (React Native) su TypeScript. Jos [kameros modulis veikia Android, iOS ir naršyklėje](https://docs.expo.dev/versions/latest/sdk/camera/).
- **Serveris ir duomenys:** Supabase – duomenų bazė, prisijungimas ir serverio funkcijos, ES regione.
- **AI:** pradžioje naudojamos turimos Claude arba ChatGPT prenumeratos per EAT jungtį (MCP). Mokamas API lieka pasirinktinis.
- **Pagrindinis principas:** AI atpažįsta maistą ir gramus, o maistines vertes pateikia duomenų bazė.
- **Pradiniai duomenys:** importuojama ChatGPT projekte sukaupta registravimo istorija.
- **Trukmė:** asmeninė versija – apie 6 savaites, pilna EAT dalis naršyklėje – apie 12 savaičių, skiriant maždaug 10 val. per savaitę.

## Ką perimame iš lyderių

Iš kiekvieno lyderio imama jo stipriausia funkcijos idėja, bet ne dizainas, tekstai ar duomenys. Palyginimas ir šaltiniai yra [rinkos analizėje](https://claude.ai/artifact/EwefvsdupX7JgPiA6YynSX).

| Iš ko | Ką perimame | Ką EAT daro geriau |
| --- | --- | --- |
| Cal AI | Kamera pasiekiama iškart, registravimas viena nuotrauka | Rodo patikimumą ir pasitikslina gramus bei riebalus |
| MyFitnessPal | Platus registras, dažni ir naujausi produktai, balsas | Brūkšninis kodas be mokamo plano |
| Cronometer | Patikrinti duomenys, iki 84 maistinių medžiagų | Parodo, kai medžiagos kiekis nežinomas, o ne lygus nuliui |
| MacroFactor | Energijos sąnaudų perskaičiavimas, nuotrauka su aprašymu | Atsižvelgia į TRAIN treniruočių dienas |
| Yazio | Badavimas, receptai, aiškus dienos vaizdas | Be reklamų |
| Lose It! | Paprastumas, kalorijų paskirstymas per savaitę | Lietuvių kalba ir lietuviški patiekalai |

## Funkciniai reikalavimai

P1 reikalinga asmeninei versijai, P2 – pilnai EAT daliai, P3 – telefonų programėlėms ir komercinei versijai.

### Registravimas

| Nr. | Funkcija | Priėmimo kriterijus | Etapas |
| --- | --- | --- | --- |
| R1 | Nuotrauka su pasirinktine pastaba | Nuotrauka Claude arba ChatGPT pokalbyje tampa EAT įrašu be perrašymo ranka | P1 |
| R2 | Aprašymas tekstu lietuviškai | „2 kiaušiniai ir riekė juodos duonos“ tampa dviem įrašais su gramais | P1 |
| R3 | Brūkšninis kodas | Baigiama per 3 s, jei produktas yra bazėje | P1 |
| R4 | Etiketės nuotrauka | Vertės 100 g nuskaitomos ir parodomos patvirtinti | P1 |
| R5 | Paieška, naujausi ir dažni produktai | Dažnas patiekalas įrašomas 2 paspaudimais | P1 |
| R6 | Savi produktai ir receptai | Receptas perskaičiuojamas pagal porcijas ir galutinį svorį | P1 |
| R7 | Dienos ar patiekalo kopijavimas | Vakarykštis valgis nukopijuojamas 2 paspaudimais | P1 |
| R8 | Balsas | Tas pats rezultatas kaip R2 | P2 |
| R9 | Registravimas be interneto | Įrašas išsaugomas ir vėliau susinchronizuojamas be dublikatų | P3 |

### Registras

| Nr. | Funkcija | Priėmimo kriterijus | Etapas |
| --- | --- | --- | --- |
| G1 | Kalorijos, baltymai, riebalai, angliavandeniai | Dienos suma ir likutis matomi pradiniame ekrane | P1 |
| G2 | Skaidulos, cukrus, sočiosios riebalų rūgštys, druska | Rodoma, kiek dienos maisto turi šiuos duomenis | P1 |
| G3 | Vanduo ir svoris | Vanduo įrašomas 1 paspaudimu, svoris rodomas su tendencija | P1 |
| G4 | Vitaminai ir mineralai | Nežinoma vertė rodoma kaip nežinoma, ne 0 | P2 |
| G5 | Badavimas, kūno apimtys, savijauta, papildai, kofeinas ir alkoholis | Kiekvieną sritį galima išjungti | P2 |
| G6 | Miegas, žingsniai, aktyvumas iš Apple Health ir Health Connect | Duomenys gaunami telefono programėlėje su naudotojo leidimu | P3 |
| G7 | Duomenų eksportas | Visas registras atsisiunčiamas vienu JSON failu (`eatntrain-json-copy-1`), iš kurio duomenis galima atkurti | P1 |

### Patarėjas

| Nr. | Funkcija | Priėmimo kriterijus | Etapas |
| --- | --- | --- | --- |
| A1 | Pradiniai tikslai | Apskaičiuojami iš ūgio, svorio, amžiaus, lyties, aktyvumo; galima keisti ranka | P1 |
| A2 | Savaitinis tikslų perskaičiavimas | Pakeitimas rodomas su priežastimi ir įsigalioja tik patvirtinus | P2 |
| A3 | Treniruočių ir poilsio dienų tikslai | Tikslas pasikeičia pagal TRAIN planą | P2 |
| A4 | Dienos likučio patarimas | Siūlo 3 patiekalus iš jūsų pačių istorijos | P2 |
| A5 | Savaitės apžvalga | Viena tendencija, viena problema, vienas veiksmas | P2 |
| A6 | Valgiaraštis ir pirkinių sąrašas | Sudaromas pagal tikslus ir savus receptus | P3 |

### Komercinė dalis

- Keli naudotojai, prenumeratos ir aiški kaina prieš registraciją (P3)
- Lietuviškų produktų tikrinimo langas administratoriui (P3)
- Lietuvių ir anglų kalbos; tekstai nuo pradžių laikomi atskirai nuo kodo (P1 pagrindas, P3 vertimas)

## AI registravimo logika

Įrašas atsiranda automatiškai, o programa klausia tik tada, kai klaida būtų reikšminga.

### Kaip naudojamos turimos prenumeratos

Naudotojas fotografuoja maistą Claude arba ChatGPT pokalbyje, o šis per EAT jungtį įrašo rezultatą į programą. Atskiro AI mokesčio tada nėra, galioja tik prenumeratos limitai.

| Būdas | Kaip veikia | Papildoma kaina | Kada naudoti |
| --- | --- | --- | --- |
| A. Claude jungtis | Claude programėlėje siunčiama nuotrauka, Claude iškviečia EAT įrankius | 0 $ | Pagrindinis būdas; [veikia Android ir iPhone](https://claude.com/docs/connectors/faq), pridedama kompiuteryje |
| B. ChatGPT jungtis | Tas pats per ChatGPT kūrėjo režimą | 0 $ | [Oficialiai nurodyta Plus ir Pro žiniatinklio versijai](https://developers.openai.com/api/docs/guides/developer-mode); įrašymą reikia išbandyti savo paskyroje |
| C. Įklijavimas | AI pateikia sutartą lentelę, ji įklijuojama į EAT | 0 $ | Atsarginis būdas su bet kuriuo AI |
| D. Mygtukas pačioje EAT | Serveris siunčia nuotrauką į AI per API | ~2 $ per mėnesį | Jei pokalbio langas pasirodys per lėtas; būtinas komercinei versijai |

**Ko prenumerata neleidžia:** ji nesuteikia API rakto pačiai programai. [ChatGPT ir API apmokestinami atskirai](https://help.openai.com/en/articles/8156019-is-api-usage-included-in-chatgpt-plus), o [Claude prenumeratos negalima naudoti kitų naudotojų užklausoms](https://code.claude.com/docs/en/legal-and-compliance).

EAT jungties įrankiai: `find_food`, `log_meal`, `correct_entry`, `undo_last`, `get_day`, `log_weight`. Trynimo viso registro įrankio nėra.

### Registravimo seka

1. Naudotojas nusiunčia nuotrauką ir pastabą į Claude arba ChatGPT pokalbį.
2. AI perduoda EAT jungčiai griežtos struktūros sąrašą: produktas, gramai, galimos ribos, paruošimo būdas, patikimumas.
3. Serveris kiekvieną produktą susieja su duomenų bazės įrašu. Eilė: jūsų ankstesni pataisymai, savi produktai, patikrinti, tada išoriniai.
4. Vertės apskaičiuojamos pagal gramus ir bazės duomenis 100 g.
5. Įrašas išsaugomas su žyma pagal lentelę.
6. Pataisius gramus ar produktą, pataisymas naudojamas kitą kartą.

| Žyma | Sąlyga | Ką daro programa |
| --- | --- | --- |
| Patikrinta | Kodas, etiketė arba pasvertas kiekis | Įrašo be klausimų |
| Įvertinta | Produktas aiškus, gramai spėjami | Įrašo, rodo gramų slankiklį |
| Neaišku | Produktas neaiškus arba paslėpti riebalai gali pakeisti sumą daugiau kaip 100 kcal | Įrašo kaip juodraštį ir užduoda vieną klausimą |

Bazėje neradus produkto, naudojamas AI įvertis, aiškiai pažymėtas „Neaišku“. Dienos suma tada rodo, kiek kalorijų dar nepatikrinta.

### Tikslumo testas

Prieš kasdienį naudojimą programa išbandoma su 50 savo patiekalų, pasvertų virtuvinėmis svarstyklėmis. Siekiama, kad vidutinė kalorijų paklaida neviršytų 20 % be pataisymų ir 10 % po vieno pataisymo. Testas kartojamas kaskart pakeitus modelį ar užklausą.

## Patarėjo skaičiavimai

Tikslus skaičiuoja aiškios formulės, o AI tik paaiškina rezultatą paprastais žodžiais.

- **Pradžia:** ramybės energija pagal Mifflin–St Jeor formulę, padauginta iš aktyvumo koeficiento.
- **Perskaičiavimas:** po 14 dienų sąnaudos vertinamos pagal suvalgytas kalorijas ir išlygintą svorio tendenciją.

```latex
\text{Sąnaudos} = \text{vidutinės suvalgytos kcal per dieną} - \frac{\Delta\,\text{svorio tendencija (kg)} \times 7700}{\text{dienų skaičius}}
```

- **7 700 kcal/kg** yra apytikslis koeficientas, todėl savaitinis pokytis ribojamas iki ±150 kcal.
- **Nepilnos dienos** į skaičiavimą neįtraukiamos. Jei per 14 dienų pilnų yra mažiau nei 10, tikslas nekeičiamas.
- **Sportas neįskaičiuojamas du kartus:** laikrodžio kalorijos rodomos, bet nepridedamos prie tikslo, nes jos jau matomos svorio tendencijoje.
- **Saugumo riba:** programa nesiūlo sparčiau kaip 1 % kūno svorio per savaitę mažinančio tikslo ir nepakeičia gydytojo ar dietologo.

## Architektūra

Visa svarbi logika yra serveryje, todėl AI modelį ar maisto duomenų šaltinį galima pakeisti neatnaujinant programėlių.

```text
Naršyklė (Expo web)  ->  Supabase (DB, Auth, Edge Functions)  <->  Open Food Facts, USDA
Claude / ChatGPT     ->  EAT jungtis (MCP, OAuth) toje pačioje Supabase
```

- **Open Food Facts:** paieška ribojama iki [10 užklausų per minutę](https://openfoodfacts.github.io/openfoodfacts-server/api), todėl Lietuvos produktai periodiškai įkeliami į atskirą savo bazės dalį, o tiesiogiai tikrinami tik nerasti kodai.
- **Sveikatos duomenys:** naršyklė neturi prieigos prie Apple Health ir Health Connect. Žingsniai ir miegas ateina iš telefono programėlės, o naršyklėje rodomi jau susinchronizuoti.
- **Kodo struktūra:** vienoje saugykloje laikoma programa, serverio funkcijos, duomenų bazės pakeitimai ir skaičiavimo formulės su testais.

## Duomenų modelis

Kiekvienas dienoraščio įrašas išsaugo tuo metu galiojusias vertes, todėl vėliau pataisytas ar ištrintas produktas nepakeičia istorijos. Tikslus lentelių aprašas yra migracijose (`supabase/migrations/`); čia – taisyklės.

### Lentelės

| Lentelė | Kas saugoma | Būsena |
| --- | --- | --- |
| `profiles` | Ūgis, gimimo metai, lytis, aktyvumas, kalba, vienetai | 0.3 |
| `targets` | Kalorijų ir medžiagų tikslai su galiojimo pradžia ir pakeitimo priežastimi | 0.3 |
| `foods` | Tavo paties produktai: pavadinimas, kodas, vertės 100 g, patikrinimo būsena. Mato tik savininkas | 1.1 |
| `reference_foods` | USDA produktai su lietuvišku pavadinimu, paieškos žodžiais, šaltiniu, licencija, versija ir įkėlimo partija. Visiems prisijungusiems tik skaitymui. Paieška: `public.search_reference_foods` (be lietuviškų raidžių, kelios žodžių dalys bet kokia tvarka; trigramų indeksas). Nauji stulpeliai (1.9): `prep` (paruošimo būdas: raw, dry, boiled, stewed, baked, grilled, pan_fried, deep_fried, breaded_fried, cured, processed, asis, unknown), `data_type` (foundation, sr_legacy, fndds, composed), `common` (trumpas AI sąrašas), `name_reviewed`, `food_group`, `composition` (sudarytiems patiekalams) | 1.1; užpildoma 1.2a (76 produktai); plečiama 1.9 (PR 3: 762 USDA produktai ir 32 sudaryti patiekalai; iš viso 870 eilučių) |
| `off_foods` | Open Food Facts produktai, **atskiroje lentelėje**, su šaltiniu, licencija (ODbL), įkėlimo data ir partija. Tik skaitymui | 1.1 (užpildoma 1.3) |
| `portions` | Porcijos gramais (riekė, šaukštas, stiklinė) savo ar USDA produktui | 1.1 |
| `recipes`, `recipe_items` | Receptas: porcijų skaičius, galutinis svoris, sudėtis (savas, USDA ar OFF produktas) | 1.1 |
| `log_entries` | Dienoraštis: diena, valgis, kiekis, verčių kopija, patikimumo žyma, būdas, pastaba | 1.1 |
| `measurements` | Svoris, apimtys, vanduo, miegas, savijauta | 1.4 |
| `ai_analyses`, `corrections` | AI atsakymas, modelis, kaina; ką AI pasiūlė ir kaip pataisyta | 2 etapas |
| `fasting_sessions` | Badavimo pradžia, pabaiga, planas | P2 |

Open Food Facts duomenys niekada nemaišomi su savais: atskira lentelė, privalomi šaltinis ir licencija, įkėlimo partija (visą partiją galima pašalinti). Taip komercinėje versijoje lengviau laikytis ODbL licencijos.

TRAIN dalis naudos tą patį `profiles` ir `measurements`, o treniruotes rašys į atskiras lenteles.

### Maistinės vertės

- Vertės saugomos **stulpeliais**: kcal, baltymai, riebalai, angliavandeniai, skaidulos, cukrus, sočiosios riebalų rūgštys, druska (100 g produkto eilutėje; viso kiekio – dienoraščio įraše). Vitaminams, mineralams ir kitoms vertėms yra `extra_nutrients` (JSON), bet **tik iš patvirtinto sąrašo**: raktas turi vienetą pavadinime (`vitamin_c_mg`, `iron_mg`, `iodine_ug`…), kiekvienas turi viršutinę ribą; nežinomas raktas atmetamas. Sąrašas yra `public.extra_nutrient_limits()` ir `src/domain/extra-nutrients.ts` (testas tikrina, kad sutampa).
- **Nežinoma vertė yra `null`, ne 0.** Duomenų bazė pati negali atskirti „nežinoma“ nuo 0, todėl atskiria programa ir importas (`src/domain/nutrient-input.ts`): tuščias laukas ar trūkstama vertė tampa `null`, įrašytas `0` lieka `0`, o neigiama, ne skaičius ar akivaizdžiai neįmanoma vertė atmetama (programoje ir bazėje).
- **USDA vertės (1.2):** angliavandeniai saugomi ES etikečių būdu – USDA „by difference“ minus skaidulos (originali reikšmė paliekama `carbs_by_difference_g_per100`); kcal imamas iš kcal lauko, kitaip Atwater Specific, kitaip Atwater General, kJ nekeičiamas; druska g = natris mg × 2,5 / 1000; trūkstanti vertė – `null`. Jei Foundation eilutėje trūksta verčių, o SR Legacy turi tą patį produktą su daugiau žinomų verčių, imama visa SR Legacy eilutė (šaltinių nemaišoma). Taisyklės: `src/domain/usda-import.ts`.
- Sumos: sudedamos tik žinomos vertės, kartu rodoma, kiek įrašų ją žinojo; jei jos nežino nė vienas įrašas, suma yra `null`, o ne 0. Receptas turi žinomą vertę tik kai ją žino **visi** ingredientai.

### Dienoraščio įrašas (`log_entries`)

- **Diena** `local_date` yra **privalomas laukas: diena, kurią pasirinko naudotojas**, o ne išvestinė iš laiko. Nenurodžius – šiandien pagal Europe/Vilnius. 00:30 užkandis gali būti priskirtas vakarykštei dienai.
- **Laikas** `eaten_at` – UTC, gali būti `null`, kai laikas nežinomas.
- **Gramai gali būti nežinomi.** Įrašas saugo viso kiekio vertes (kcal ir kitas, gali būti `null`), o gramus ir vertes 100 g – kai žinomi. Kai žinomi gramai ir vertės 100 g, viso kiekio vertes skaičiuoja duomenų bazė viena funkcija (`scale_per_100g` = vertė 100 g × gramai / 100), o `src/domain/entry-totals.ts` daro tą patį; testas tikrina, kad rezultatai sutampa. Kai žinoma tik „650 kcal“, laikoma 650 kcal, gramai `null`.
- **Tikslumas:** vertės 100 g saugomos su 3 skaitmenimis po kablelio (kcal – 1), gramai – 1, viso kiekio vertės – tiksliai (6 skaitmenys), **nieko neapvalinama saugant**. Apvaloma tik rodant (`formatAmount`): labai mažas kiekis rodomas „<0,01“, niekada kaip tikras 0, o nežinomas – kaip nežinomas. Įvedant teigiama vertė, per maža tokiam tikslumui, yra klaida (`too-small`), o ne tylus 0.
- **Kas nutinka pakeitus įrašą** (viena taisyklė bazėje `entry_total` ir `totalsAfterChange` programoje, tos pačios bylos testuose):
  - Jei žinomi ir vertė 100 g, ir gramai – viso kiekio vertė visada apskaičiuojama; paduota reikšmė ignoruojama. Taip pat kai `null` tampa gramai: ranka įvesta reikšmė (pvz. 650 kcal) pakeičiama apskaičiuota.
  - Jei vertė buvo apskaičiuota, o dabar jos pagrindas (vertė 100 g arba gramai) tapo nežinomas, ir tame pačiame pakeitime nepateikta kita viso kiekio vertė – ji tampa `null`, o ne sena skaičiuota reikšmė.
  - Ranka įvesta viso kiekio vertė (be vertės 100 g arba be gramų) išlieka, kol nepasikeičia jos pačios. Tame pačiame pakeitime pateikta kita vertė yra nauja įvesta vertė. Riba: nauja įvesta vertė, lygi senai apskaičiuotai, neatskiriama nuo „nieko nepateikta“.
  - Kiekviena maistinė medžiaga vertinama atskirai.
- **Atkūrimas** nieko neperskaičiuoja: senas įrašas grįžta tokiomis vertėmis, kokios buvo (`restore-backup.sh` įjungia `eatntrain.restore`, kurį gali naudoti tik duomenų bazės savininko rolė, ne `authenticated`).
- **Valgis:** pusryčiai, pietūs, vakarienė, užkandžiai. **Patikimumo žyma:** Patikrinta (`verified`), Įvertinta (`estimated`), Neaišku (`unclear`). **Įrašymo būdas:** ranka, kodas, etiketė, Claude, importas. Taip pat pastaba.
- **Verčių kopija:** pavadinimas, gramai, vertės 100 g ir viso kiekio vertės yra paties įrašo. Produkto ar recepto pataisymas ar ištrynimas senų įrašų nekeičia.
- **Dublikatai:** kiekvieną siuntimą pažymi programos sugeneruotas `client_id`; `(user_id, client_id)` unikalus, todėl pakartotas siuntimas nesukuria antros eilutės.
- **Ištrynimas:** žyma `deleted_at` (visose naudotojo lentelėse). „Atšaukti“ ją nuima. Ištrintas įrašas į sumas neįeina. Tikro `DELETE` nėra jokiam naudotojui: nei politikos, nei teisės.
- **Ryšiai:** įrašas, porcija ar recepto ingredientas gali rodyti tik to paties naudotojo produktą ar receptą (sudėtinis užsienio raktas). Produktai ir receptai taip pat trinami žyma, todėl juos naudojantys receptai nesugriūva.

## Kokybė, saugumas ir privatumas

Mityba, svoris ir savijauta gali būti sveikatos duomenys pagal BDAR, todėl apsauga įdiegiama nuo pirmos versijos.

- Kiekvienas naudotojas mato tik savo duomenis; taisyklė galioja pačioje duomenų bazėje.
- AI ir kitų paslaugų raktai laikomi tik serveryje, niekada programoje.
- Nuotraukos lieka Claude arba ChatGPT pokalbyje pagal tos paskyros nustatymus; EAT saugo tik rezultatą.
- AI jungtis veikia tik prisijungus, mato tik vieno naudotojo duomenis ir gali būti bet kada atjungta.
- Naudotojas gali eksportuoti ir ištrinti visus savo duomenis.
- Atsarginė kopija: nemokamas Supabase jų nedaro, todėl kartą per savaitę (ir paleidus ranka) GitHub Actions daro šifruotą duomenų kopiją (`.github/workflows/backup.yml`), laiko 90 dienų ne git, o atkūrimas išbandomas testuose. Instrukcija: `docs/ATKURIMAS.md`.
- AI užklausoms taikomas dienos limitas, kad klaida nesukurtų didelės sąskaitos.
- Pradinis ekranas atsidaro per 2 s vidutiniame telefone.
- Prieš komercinį paleidimą: aiškus sutikimas, poveikio duomenų apsaugai vertinimas, sutartys su paslaugų teikėjais ir teisininko peržiūra.

## Įgyvendinimo planas

Kiekvienas etapas baigiasi veikiančia programa, kurią galima iškart naudoti. Trukmė yra preliminarus vertinimas, skaičiuojant apie 10 val. per savaitę.

| Etapas | Savaitės | Darbai | Baigta, kai |
| --- | --- | --- | --- |
| 0. Pagrindas | 1 | Saugykla, agento taisyklės, Expo projektas, Supabase, prisijungimas, 5 ekranų eskizai | Prisijungus dienos ekranas atsidaro kompiuterio ir telefono naršyklėje |
| 1. Registras ir istorija | 2–3 | Duomenų modelis, produktų įkėlimas, paieška, kodas, receptai, vanduo, svoris, tikslai, CSV, ChatGPT istorijos importas | Diena suregistruojama be AI, o istorijos dienų sumos sutampa su šaltiniu |
| 2. AI per prenumeratą | 4–5 | Claude jungtis, ChatGPT bandymas, įklijavimas, etiketė, susiejimas su baze, pataisymai | Nuotrauka iš Claude programėlės telefone tampa EAT įrašu |
| 3. Tikslumo bandymas | 6 | 50 pasvertų patiekalų testas, užklausų ir porcijų taisymas | Pasiekta 20 % ir 10 % paklaidos riba |
| 4. Platus registras | 7–9 | Mikroelementai, badavimas, savijauta, papildai, balsas | Veikia R8, G4 ir G5 |
| 5. Patarėjas | 10–12 | Sąnaudų perskaičiavimas, dienos patarimas, savaitės apžvalga, TRAIN jungtis | Veikia A2, A4, A5; A3 paruoštas TRAIN planui |
| 6. Telefonų programėlės | Po sprendimo | Android ir iPhone versijos, registravimas be interneto, Apple Health, Health Connect | Veikia R9 ir G6 |
| 7. Komercinė versija | Po sprendimo | AI per API, uždaras bandymas, prenumerata, lietuviškų produktų tikrinimas, teisinė dalis | Parduotuvės patvirtina programą |

### Darbas su Claude Code

Agentas rašo visą kodą, o jūs tvirtinate ekranus, išbandote rezultatą ir valdote paskyras bei slaptažodžius.

1. Saugykloje laikomas `CLAUDE.md` su taisyklėmis ir ši specifikacija.
2. Vienai užduočiai skiriama viena funkcija, pvz., R3, su jos priėmimo kriterijumi.
3. Agentas pirma pateikia planą, tada parašo kodą ir automatinius testus.
4. Pakeitimas priimamas tik praėjus testams ir jums išbandžius jį telefono naršyklėje.
5. Duomenų bazės pakeitimai pirma bandomi kopijoje, o prieš juos daroma atsarginė kopija.
6. Raktai laikomi serverio nustatymuose, ne pokalbyje ir ne kode.

### ChatGPT istorijos importas

Istorija įkeliama CSV formatu, viena eilutė – vienas produktas.

- Stulpeliai: `data, laikas, valgis, produktas, kiekis_g, kcal, baltymai_g, riebalai_g, angliavandeniai_g, saltinis, pastaba`.
- Trūkstamos vertės paliekamos tuščios ir nespėjamos.
- Prieš įkeliant parodomos dublikatų, neįprastų kiekių ir dienų sumų klaidos.
- Importuoti įrašai gauna žymą „Įvertinta“, o dažniausi patiekalai tampa greitaisiais pasirinkimais.
- Svorio istorija pateikiama atskirai: `data, svoris_kg`.

### Sprendimo taškai

- **Po 3 etapo:** jei tikslumo riba nepasiekta, pirma gerinamas registravimas, o ne pridedamos naujos funkcijos.
- **Po 5 etapo:** komercinė versija pradedama, jei pats programa naudojotės bent 25 iš 30 dienų ir bent 5 iš 10 bandytojų ja naudojasi po mėnesio.

### Pirmos savaitės darbai

- [ ] Sukurti GitHub ir Supabase paskyras, prijungti Claude Code
- [ ] Patvirtinti 5 ekranus: diena, registravimas, produktas, tendencijos, nustatymai
- [ ] Paleisti tuščią programą kompiuterio ir telefono naršyklėje
- [ ] Sukurti duomenų lenteles ir prieigos taisykles
- [ ] Išeksportuoti ChatGPT istoriją ir pradėti sverti 50 testo patiekalų

## Išlaidos

Asmeninė naršyklės versija gali veikti be papildomų mokesčių, išskyrus jau turimas prenumeratas. Kainos be PVM.

| Išlaida | Asmeninė versija | Komercinė versija |
| --- | --- | --- |
| [Supabase](https://supabase.com/kb/faqs/platform/database-only-cost) | 0 $; projektas sustabdomas po savaitės mažo aktyvumo, kopijas darome patys | Nuo 25 $ per mėnesį |
| AI analizės | 0 $ per turimą prenumeratą; ~2 $ per mėnesį, jei įjungiamas API mygtukas | Auga pagal analizių skaičių |
| [Google Play](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en-GB) | 0 $, jei programėlė įdiegiama tiesiogiai | 25 $ vieną kartą |
| [Apple Developer](https://capgo.app/blog/how-to-create-apple-developer-and-google-play-developer-accounts/) | 0 $ naršyklėje; 99 $ per metus programėlei per TestFlight | 99 $ per metus |

API mygtuko skaičiavimas: 5 analizės per dieną, apie 3 000 įvesties ir 800 išvesties žetonų kiekvienai (prielaida). Pagal [Claude kainas](https://platform.claude.com/docs/en/about-claude/pricing) tai sudaro apie 0,014 $ už analizę su Sonnet 5.5 ir apie 0,0007 $ su pigesniu Haiku 5.5. Modelį reikia rinktis pagal 50 patiekalų testą, o ne vien pagal kainą.

## Rizikos ir atviri sprendimai

Didžiausia rizika yra netikslios porcijos, todėl tikslumo bandymas eina prieš papildomas funkcijas.

| Rizika | Ką darome |
| --- | --- |
| AI neteisingai įvertina gramus ar riebalus | Vienas patikslinantis klausimas, pataisymų atmintis, pasvertų patiekalų testas |
| Trūksta lietuviškų produktų | Etiketės nuotrauka, po jos produktas lieka savo bazėje |
| ODbL licencija riboja komercinį naudojimą | Atskirti duomenų šaltiniai, teisininko peržiūra prieš paleidimą |
| Apimtis per didelė vienam žmogui | Etapai paleidžiami atskirai, P2 ir P3 gali laukti |
| Parduotuvė vėluoja patvirtinti | Naujai asmeninei Google paskyrai reikia [12 bandytojų 14 dienų iš eilės](https://support.google.com/googleplay/android-developer/answer/14151465); juos rinkti iš anksto |

### Priimti sprendimai

- Visą programą programuoja Claude Code agentas.
- Kol kas naudojama tik naršyklės versija, todėl Apple mokesčio nėra.
- Pradiniai duomenys bus perkelti iš ChatGPT projekto.
- Pagrindinis AI būdas yra Claude jungtis; ChatGPT lieka papildomas.
