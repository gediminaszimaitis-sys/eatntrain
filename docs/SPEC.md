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
| G7 | Duomenų eksportas | Visas registras atsisiunčiamas CSV formatu | P1 |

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

Kiekvienas dienoraščio įrašas išsaugo tuo metu galiojusias vertes, todėl vėliau pataisytas produktas nepakeičia istorijos.

| Lentelė | Kas saugoma |
| --- | --- |
| `profiles` | Ūgis, gimimo metai, lytis, aktyvumas, kalba, vienetai |
| `targets` | Kalorijų ir medžiagų tikslai su galiojimo pradžia ir pakeitimo priežastimi |
| `foods` | Produktas, kodas, šaltinis, licencija, patikrinimo būsena |
| `nutrients`, `food_nutrients` | Maistinės medžiagos ir jų kiekis 100 g; nežinomos vertės neįrašomos |
| `portions` | Porcijos gramais: riekė, šaukštas, stiklinė |
| `recipes`, `recipe_items` | Sudėtis, porcijų skaičius, galutinis svoris |
| `log_entries` | Laikas, valgis, gramai, verčių kopija, būdas, patikimumo žyma |
| `ai_analyses` | AI atsakymas, modelis, užklausos versija, kaina |
| `corrections` | Ką pasiūlė AI ir kaip buvo pataisyta |
| `measurements` | Svoris, apimtys, vanduo, miegas, savijauta |
| `fasting_sessions` | Badavimo pradžia, pabaiga, planas |

Open Food Facts duomenys turi savo šaltinio žymą ir laikomi atskirai nuo savų įrašų. Taip komercinėje versijoje lengviau laikytis ODbL licencijos.

TRAIN dalis naudos tą patį `profiles` ir `measurements`, o treniruotes rašys į atskiras lenteles.

## Kokybė, saugumas ir privatumas

Mityba, svoris ir savijauta gali būti sveikatos duomenys pagal BDAR, todėl apsauga įdiegiama nuo pirmos versijos.

- Kiekvienas naudotojas mato tik savo duomenis; taisyklė galioja pačioje duomenų bazėje.
- AI ir kitų paslaugų raktai laikomi tik serveryje, niekada programoje.
- Nuotraukos lieka Claude arba ChatGPT pokalbyje pagal tos paskyros nustatymus; EAT saugo tik rezultatą.
- AI jungtis veikia tik prisijungus, mato tik vieno naudotojo duomenis ir gali būti bet kada atjungta.
- Naudotojas gali eksportuoti ir ištrinti visus savo duomenis.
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
