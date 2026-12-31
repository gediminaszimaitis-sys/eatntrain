# Užduotys

Būsenos: `[ ]` nepradėta, `[~]` daroma, `[x]` savininko patvirtinta. Viena užduotis – viena šaka.

> **Eilė po 0xCal palyginimo (savininko sprendimas 2026-12-30):** (1) užduočių sąrašo atnaujinimas (šis docs PR) → (2) UI.2 → 1.3c OFF produktų pavadinimai ir B/R/A (maža užduotis; po UI.2 PR 4, prieš UI.3; pirmiausia tik planas) → (3) UI.3 (3a–3d) → (4) UI.4 kartu su 1.8 (viena vieta tam pačiam darbui) → (5) nauja 1.10 Bendra produktų bazė (pirmiausia planas) → (6) 1.9 PR 4–6. Viena užduotis vienu metu; kitą pradėti tik savininkui leidus. UI.1 lieka `[~]`, kol savininkas patvirtins telefone.

## 0 etapas. Pagrindas

### [x] 0.1 Projekto karkasas
- Expo Router, TypeScript `strict`, lint, testai, `npm run check`, automatinis tikrinimas GitHub Actions.
- 5 tušti ekranai: Diena, Registruoti, Produktai, Tendencijos, Nustatymai; apatinė navigacija; šviesi ir tamsi tema.
- `.gitignore` apima `.env*` ir `private/`; pridėtas `.env.example` be tikrų reikšmių.
- **Baigta, kai:** `npm run check` praeina, o visi 5 ekranai atsidaro 360 px pločio lange be slinkimo į šoną.

### [x] 0.2 Ekranų eskizai su išgalvotais duomenimis
- Apatinė juosta: Diena, Įrašyti, Produktai, Pokytis, Profilis. Vieno produkto ekranas (`/produktas/[id]`) yra virš skirtukų.
- Diena: kcal ir baltymų likutis, riebalai ir angliavandeniai, nepatikrintos kalorijos, valgiai su „+“, vanduo, suskleistos papildomos medžiagos.
- Įrašyti: pasirinktas valgis, paieška, dažni, kodas, įklijavimas. Produktas: gramai ir vertės. Pokytis: svoris ir kcal. Profilis: duomenys, tikslai, Claude jungtis (maketas).
- **Baigta, kai:** savininkas patvirtina kiekvieną ekraną. Iki tol duomenų bazės nekurti.

### [x] 0.3 Supabase, prisijungimas ir paskelbimas
- Vienas tikras Supabase projektas ES regione (nemokamas limitas – 2 projektai, antras skirtas TRAIN). Antro, bandymų projekto nėra: migracijos, RLS ir `seed.sql` tikrinamos laikinoje vietinėje Supabase GitHub Actions aplinkoje.
- Prisijungimas el. paštu ir slaptažodžiu, sesija išlieka atnaujinus puslapį; registracija išjungta.
- Lentelės `profiles` ir `targets` su RLS; asimetriniai JWT raktai (jų reikės MCP jungčiai).
- Migracijos į tikrą bazę (nuo 2026-12-18): įprastos – automatiškai po žalio `check` ant `main` (kopija → dry-run → taikymas); pavojingos ir neaiškios – rankiniu darbo srautu „Migracijos į tikrą bazę“ (tik iš `main`, su patvirtinimo žodžiu ir pirmiau parodytu bandomuoju paleidimu); abu per `SUPABASE_DB_URL` (Session pooler).
- Paskelbimas: Cloudflare Workers Static Assets su GitHub integracija. Peržiūrų (preview) nėra; jei kada nors atsirastų, jose rodomi tik eskizai su juosta „BANDYMŲ APLINKA“.
- Trūkstant aplinkos kintamųjų programa rodo aiškią klaidą, o ne išgalvotus duomenis.
- **Baigta, kai:** savininkas prisijungia telefone per HTTPS nuorodą, o RLS testas praeina.
- **Būsena:** patvirtinta 2026-12-17. Adresas `https://eatntrain.ntx-crm.workers.dev`; registracija Supabase išjungta; telefone sesija išlieka, `/produktai` atsidaro tiesiogiai, pavyzdinių duomenų juosta matoma, atsijungimas veikia. Neužbaigta: savininkas dar nepatvirtino, ar Supabase „JWT Signing Keys“ turi asimetrinį raktą (Current) – tai reikia patikrinti iki 2.1 (MCP jungtis). Pirma migracija (`profiles`, `targets`) pritaikyta tikrai bazei savininko ranka per darbo srautą „Migracijos į tikrą bazę“.

## 1 etapas. Registras ir istorija

> **Eiliškumo pakeitimas (2026-12-18, savininko sprendimas).** Dabar: 1.2 PR 3 (įrašymas ir tikra Diena), iškart po jo – 1.6 „Fotografuoti“ pačioje EAT. **Atidėta:** 1.2 PR 2 (likę produktai) ir PR 4–7, 1.3 (brūkšninis kodas), 1.5 (ChatGPT istorija – vėliau atsisakyta 2026-12-27), 2.1 (Claude jungtis/MCP). Atidėtų užduočių turinys nekeičiamas, jos laukia savininko nurodymo.

### [x] 1.1 Duomenų modelis ir skaičiavimai
- Lentelės `foods`, `reference_foods` (USDA), `off_foods` (Open Food Facts, atskirai), `portions`, `recipes`, `recipe_items`, `log_entries` su RLS, žymomis vietoj trynimo ir verčių kopija įraše; diena `local_date` – naudotojo pasirinkta; gramai gali būti nežinomi.
- Skaičiavimai: viena tiksli formulė bazėje ir `src/domain` (testas lygina; vertės 100 g su 3 skaitmenimis, nieko neapvalinama saugant, rodant – „<0,01“), taisyklė pakeitus įrašą (pagrindas tapo nežinomas → `null`, įvesta suma išlieka), sumos su žinomų verčių dalimi, receptai, `null` vs 0 (visas kelias nuo laukelio ir importo iki bazės).
- Šifruota atsarginė kopija kartą per savaitę (GitHub Actions, 90 dienų) ir atkūrimo testas, lyginantis visas vertes ir tai, kad atkūrimas neperskaičiuoja senų įrašų; `docs/ATKURIMAS.md`.
- **Baigta, kai:** testai apima `null` vertes, gramų perskaičiavimą, dienos ribą ir nekintančią istoriją, o atkūrimo testas praeina.
- Migracija į tikrą bazę taikoma tik savininko ranka (dry-run, `TAIKYTI`, kodas).
- **Būsena:** patvirtinta 2026-12-17: savininkas patvirtino migraciją ir pirmą šifruotą kopiją (Actions → „Atsarginė kopija“ žalia, failas Artifacts skiltyje). Pirmas tikras paleidimas rado klaidą (`gpg --list-packets` be slaptafrazės grąžina 2); patikra perkelta į `scripts/verify-backup-file.sh`, kurį naudoja ir CI (PR su šia pataisa).

### [~] 1.2 Produktai, paieška ir dienos registras (R5, R6, R7, G1, G2)
- USDA pagrindiniai produktai su lietuviškais pavadinimais; paieška be lietuviškų raidžių irgi randa.
- **Privalomas darbas PR 3 (bendros USDA porcijos):** porcijos be `user_id` bus įkeltos pasikartojančia duomenų migracija (`*_reference_data_*.sql`). Dabartinė atkūrimo tvarka (`scripts/restore-backup.sh`: patikra „lentelė tuščia“ ir `delete from public.reference_foods`) tada sustotų: `portions` turi išorinį raktą į `reference_foods`, o bendros porcijos būtų netuščios. Reikia: bendras porcijas laikyti tokia pat bendra lentele kaip `reference_foods` (tuščio tikslo patikroje jos praleidžiamos), prieš `reference_foods` trynimą pašalinti bendras porcijas, atkūrus iš kopijos pakartotinai paleisti duomenų migracijas, o dienoraščio ir savų porcijų ryšius palikti nepakitusius. **Testas** (`scripts/test-restore-usda.sh`, kuris veikia ir vietoje, ir GitHub Actions): kopija be porcijų ir kopija su dalimi jų → po atkūrimo yra visos USDA porcijos, produktų ir porcijų ryšiai bei dienoraštis nepakitę.
- **Skaidymas:** 1a migracija, importas ir testai (be ekrano); 1b Produktų ekranas; 2 – likę produktai; 3 – įrašymas ir Diena (su dažnomis porcijomis: kiaušinis, bananas, obuolys, duonos riekė, šaukštas aliejaus; USDA porcijų svoriai ir valgomos dalies svoris); 4 – eilė neprisijungus; 5 – savi produktai; 6 – receptai; 7 – kopijavimas, tikslas, juostų sutvarkymas. PR su migracija: pirma migracija sujungiama ir pritaikoma, tik tada ekranas.
- **Būsena:** 1a atlikta (sujungta, migracija pritaikyta tikrai bazei). 1b – Produktų ekranas su tikra paieška – atliktas PR (laukia savininko patvirtinimo); įrašymo mygtuko jame dar nėra, jis ateis su PR 3.
- **PR 3a (migracija, be ekrano):** `log_meal` (keli produktai vienu kartu, visi arba nė vieno, pakartojimas pagal `client_id`), `batch_id`, metodas `photo`, AI stulpeliai, bendros USDA porcijos su unikalumu, `recent_foods`/`frequent_foods`, atkūrimo pataisymas ir testai. **PR 3b (ekranas)** jungiamas tik kai migracija pritaikyta (patikrinti GitHub Actions žurnale).
- **PR 3b (ekranai, be migracijos):** Produktai, Įrašyti ir Diena rodo tik tikrus duomenis; produkto kortelėje – įrašymo forma; Įrašyti – „+“ iš paskutinių ir dažnų; Diena – sumos, įrašų taisymas, trynimas ir „Atšaukti“. Laukia savininko patvirtinimo (be jo nejungiama).
- **Baigta, kai:** dažnas produktas įrašomas 2 paspaudimais, o visa diena suregistruojama be AI.
- **R7 (kopijavimas):** #41 (migracija `copy_entries`, pritaikyta), #42 (ekranai, sujungta), **#43** (`recent_foods`/`frequent_foods` praleidžia suplanuotas dienas; pritaikyta tikrai bazei 2026-12-22 rankiniu darbu, 17 iš 17 migracijų, neįtaikytų nėra). **R6 receptai, B1 (#44)**: migracija `20261229090000_recipes_server.sql` (`recipes.weighed`, `recipe_per100`, `save_recipe`, recepto šaka `log_meal`) sujungta ir pritaikyta tikrai bazei 2026-12-22 rankiniu darbu (18 iš 18 migracijų, neįtaikytų nėra). **B2 (receptų ekranai) – PR atidarytas, laukia savininko:** `Receptai` (sąrašas, mygtukas Produktų ekrane) ir `Receptas` (kurti, keisti, ištrinti su atšaukimu, vertės tik iš serverio, „Įrašyti į dieną“ porcijomis arba gramais per `log_meal`). Migracijų nėra. **B3 (PR atidarytas, laukia savininko; migracijų nėra):** receptai produktų ir „Įrašyti“ paieškoje, „Dažni“/„Neseniai“ su „+“ (pranešimas su kiekiu ir „Atšaukti“), ištrinti receptai nerodomi, recepto įrašų kopijavimas (patikrintas DB testu), perspėjimas išeinant iš recepto su neišsaugotais pakeitimais. **B4:** užbaigimas.

### [~] 1.3 Brūkšninis kodas (R3) – pradėta 2026-12-26
- Open Food Facts pagal API taisykles: savas User-Agent, užklausų ribos, vietinė kopija.
- **Baigta, kai:** 10 savininko produktų nuskenuota telefonu; nerastas kodas leidžia sukurti savo produktą.
- **Skaidymas (patvirtintas 2026-12-26), eiliškumas A → D → B → C → E → F:** A skaičiavimai ir testai (sujungta); **D skaitytuvas** (gyva kamera, kodo nuotrauka, skaičių įvedimas; ieško tik tarp mano produktų; kodas pridedamas savam produktui) – sujungta, išbandyta telefone; B migracija (`log_meal` priima `off_food_id`, `service_role` rašo į `off_foods`) – PR atidarytas, laukia patvirtinimo; C funkcija `barcode-lookup` (reikia OFF naudojimo formos, `OFF_CONTACT`) – PR atidarytas, skelbti tik po B pritaikymo; E paieška OFF ir įrašymas; F baigiamasis (10 produktų telefonu).

### [x] 1.3b Gėrimai mililitrais – sujungta 2026-12-20
- Kiekvienas produktas turi vieną vienetą (100 g arba 100 ml), įrašas – tą patį; tankio nėra, 1 ml ≠ 1 g. Gėrimai rodomi ir įrašomi ml, maistas g.
- Padaryta: #34 ir #35 (migracijos, pritaikytos), #36 (funkcijos `barcode-lookup` ir `photo-log`, paskelbtos), #37 (migracija `move_food_barcode`, pritaikyta), #38 (programos duomenų sluoksnis), #39 (ekranai).
- **Būsena:** tikro telefono bandymą daro savininkas (etiketė 100 ml → įrašyta 330 ml → Diena → pataisyta 250 ml → ištrinta; gėrimo brūkšninis kodas; nuotrauka su gėrimu).

### [~] 1.3c OFF produktų pavadinimai ir B/R/A – 3 PR
- Eilėje: po UI.2 PR 4, prieš UI.3. Maža užduotis (savininko sprendimas 2026-12-31). Pirmiausia trumpas planas ir savininko patvirtinimas; kodo nerašyti, kol UI.2 PR 4 nesujungtas.
- **(1) Pavadinimai.** Kai Open Food Facts įraše nėra `product_name_lt`, serveris vieną kartą išverčia pavadinimą su AI ir išsaugo `off_foods` lentelėje ATSKIRAME lauke (migracija – atskiras PR, pirmiausia ji, tik paskui ekranas). Ekrane rodoma „išversta automatiškai“; originalus OFF pavadinimas lieka ir išliekamas (nekeičiamas). Vertimas nedaromas pakartotinai tam pačiam įrašui.
- **(2) Vertės.** OFF paieškos rezultate rodyti kcal ir B/R/A: 100 g (arba 100 ml) ir pasirinktam kiekiui; nežinoma vertė – „–“ (niekada 0).
- OFF duomenys lieka atskirai nuo savų (ODbL, žr. 1.10); AI nekuria maistinių verčių, tik išverčia pavadinimą.
- **Savininko sprendimai (2026-12-31):** modelis Haiku 5.5 (kainas patikrinti dokumentacijoje prieš rašant kodą); riba 20 vertimų per dieną vienam naudotojui, atskira nuo nuotraukų ribos, bet kaina įskaičiuojama į bendrą mėnesio sumą (10 USD riba); kalbos neaptikinėjame – verčiame visada, kai nėra `product_name_lt`; jei pavadinimas jau lietuviškas, modelis grąžina jį nepakeistą (taisyklė nurodymuose + testas); klaida ar riba – rodomas originalas; verčiama tik atidarius įrašą, ne masiškai.
- **Eilė (3 PR):** **PR 1 – B/R/A eilutė sąrašuose, produkto puslapyje ir įrašymo formoje pasirinktam kiekiui (be migracijos) – atidarytas #92**; PR 2 – migracija `20270110090000_off_name_lt_auto.sql` (`off_foods.name_lt_auto`, `name_lt_auto_at`, `ai_usage.kind` reikšmė `'translate'`) – **atidarytas #PRNR; įprasta pagal `check-migration-safety`; koordinatorius taiko rankiniu būdu po šviežios kopijos; netaikyta tikrai bazei**; PR 3 – serverio funkcija ir ekranas („išversta automatiškai“) – tik kai PR 2 pritaikytas tikroje bazėje; funkcijai reikės: 20/dieną ribos pagal rūšį ir mėnesio sumos įskaitant `translate` (žr. SPRENDIMAI), `ai_set_kind` papildymo `'translate'`.
- **Baigta, kai:** OFF produktas be lietuviško pavadinimo rodomas išverstu pavadinimu su žyma, o rezultate matosi kcal ir B/R/A su „–“ nežinomoms vertėms; testai ir e2e žali.

### [~] 1.4 Tikslai, vanduo, svoris, eksportas ir kopija (A1, G3, G7)
- **Baigta, kai:** vienas JSON failas (`eatntrain-json-copy-1`) atsisiunčiamas Profilyje, jo eilučių skaičiai atitinka bazę, o atkūrimas iš jo išbandytas (savininko sprendimas 2026-12-24: JSON vietoj CSV).
- **Eilė (4 PR, savininko patvirtinta):** PR 1 – G7 „Atsisiųsti visus duomenis“ (be migracijos) – sujungtas (#58); PR 2 – migracija `20270102090000_measurements_goals.sql` (`measurements`: svoris gramais ir vanduo ml; tikslo rūšis ir tempas profilyje; tikslo šaltinis ir įvestys) – sujungta (#59) ir **pritaikyta 2026-12-24** (21 iš 21 migracijų); PR 3 – A1 tikslai (Mifflin–St Jeor × aktyvumas, makro, ≤ 1 % per savaitę, tik patvirtinus; `measurements` išimta iš `OPTIONAL_TABLES`) – sujungta (#60); PR 4 – G3 vanduo (1 paspaudimas, 250 ml) ir svoris su tendencija – **PR atidarytas, be migracijos; laukia telefono bandymo** (1.4 žymima baigta tik savininkui išbandžius). Migracijos taikomos savininko rankiniu būdu (JSON kopija, `TAIKYTI`, kodas, `KOPIJA_PAS_MANE`).

### [~] 1.4b Apple Health importas per „Shortcuts“ (svoris ir vanduo)
- **Tikslas:** svoris ir vanduo iš Apple Sveikatos patenka į `measurements` per „Shortcuts“ automatiką; ta pati serverio funkcija vėliau tiks tikrai iPhone programėlei (HealthKit). Savininko planas ir sprendimai patvirtinti 2027-01-05.
- **Eilė (3 PR):** PR 1 (#62, sujungtas, **migracija pritaikyta 2027-01-05**, 22 iš 22) – migracija `20270105090000_health_import.sql` (`measurements.source` ir `external_key`, raktų lentelė `health_import_keys`, funkcijos `create_health_key`, `revoke_health_key`, `health_import`); PR 2 (#63, sujungtas) – Edge Function `health-import` (vienetai, paketo tikrinimas, vienodas 401 nežinomam ir atšauktam raktui, atmeta užklausas su `Origin`); PR 3 – **PR atidarytas, be migracijos ir be funkcijos pakeitimų; laukia savininko patvirtinimo**: Profilis „Apple Sveikatos importas“ (sukurti raktą, parodyti vieną kartą, atšaukti), šaltinio žyma „Apple Sveikata“ svoriui ir vandeniui, instrukcija lietuviškai (`docs/APPLE-SVEIKATA.md` ir ta pati kortelėje). **Laukia telefono bandymo su tikru „Shortcuts“; 1.4b žymima baigta tik savininkui išbandžius.**
- **Pirmam importui rekomenduojama:** vanduo – 30 dienų, svoris – iki 365 dienų (kad tilptų į 500 importuotų eilučių per dieną ribą).
- **Baigta, kai:** pakartotas siuntimas nedubliuoja, ranka įvesti įrašai niekada neperrašomi, atšauktas raktas nieko neįrašo, o savininkas įrašus iš telefono pamatė su šaltinio žyma.

### [-] 1.5 ChatGPT istorijos importas – ATSISAKYTA (savininko sprendimas 2026-12-27; nedaroma)
- Formatas aprašytas SPEC. Failai tik `private/`. Pirma peržiūra ir klaidų sąrašas, tada įkėlimas.
- **Baigta, kai:** pakartotas importas nesukuria dublikatų, o dienų sumos sutampa su CSV.

### [~] 1.6 „Fotografuoti“ pačioje EAT (R1) – tik patiekalo nuotrauka
Etiketės nuotrauka (R4) – vėliau. Planas patvirtintas 2026-12-18 su savininko pataisymais. Skaidymas: **1.6a** (migracija `ai_usage` ir testai), **1.6b** (Edge Function ir paskelbimas), **1.6c** (ekranai). 1.6a gali būti sujungtas pats, jei patikra laiko migraciją įprasta, o `check` ir `database` žali; 1.6b ir 1.6c – tik savininkui patvirtinus.
- **Kelias:** nuotrauka (kamera ar galerija) ir neprivaloma pastaba → sumažinimas telefone, EXIF ir vietos pašalinimas → Edge Function → produktai ir gramai → peržiūra ir taisymas → `log_meal` su metodu `photo`. Pirmą kartą – aiškus pranešimas, kad nuotrauka siunčiama „Anthropic“ atpažinimui, ir sutikimas.
- **Susiejimas:** serveris AI duoda VISŲ bazės produktų sąrašą (pavadinimas, būsena „žalias / virtas / sausas…“, trumpas numeris). AI grąžina numerį, iki 2 alternatyvų arba „nėra sąraše“. Tikrą id pagal numerį nustato serveris; neteisingas numeris = atitikmens nėra. AI tikrų id nemato. `search_reference_foods` lieka rankiniam pakeitimui. Kai produktų bus šimtai: sąrašas filtruojamas pagal kategoriją pirmu pigiu kvietimu arba pagal paieškos žodžius (ne visas sąrašas kiekvieną kartą).
- **Žalias / virtas:** jei lėkštėje paruoštas maistas, o bazėje tik žalias ar sausas variantas, tyliai nepasirenkama: įspėjimas ir prašymas pasirinkti. Testas: virti ryžiai niekada netampa sausais.
- **Paslėpti riebalai:** aliejus, sviestas, padažas – atskira, aiškiai pažymėta spėjimo eilutė, pagal nutylėjimą neįtraukta.
- **Produktas be atitikmens:** AI gali duoti įvertintas vertes 100 g, bet tik su „Neaišku“. Produktui su atitikmeniu AI vertės ignoruojamos.
- **Žymos:** AI įrašas niekada automatiškai nėra „Patikrinta“. „Patikrinta“ – tik kai produktas patvirtintas, o naudotojas pats pažymi „Pasvėriau“ ir įveda gramus. Gramų pakeitimas iš akies lieka „Įvertinta“.
- **`ai_usage` (1.6a):** naudotojas tik skaito savo eilutes; rašo tik Edge Function (service_role) per keturias funkcijas, tik šiai lentelei. Vieta dienos ir mėnesio limite rezervuojama atomiškai prieš kviečiant AI. Tas pats užklausos id antro AI kvietimo nedaro (net kai pirmas dar vyksta ar atsakymas dingo); 24 val. saugomas tik struktūruotas atsakymas, be nuotraukos ir pastabos.
- **Funkcija (1.6b):** laiko riba 60 s; prieiga tik iš mūsų svetainės adreso ir prisijungus; žurnaluose nei nuotraukos, nei pastabos; dydžio riba; tekstas nuotraukoje ir pastaboje – duomenys, ne nurodymai; griežta atsakymo schema. Nuotrauka nesaugoma. Raktas tik Supabase paslaptyse; savininkas jį įveda pats.
- **Paskelbimas:** per GitHub Actions su apribotu Supabase raktu (žingsniai bus `docs/PASKELBIMAS.md`; šios taisyklės keitimas – 1.6b).
- **iPhone:** Safari kamera, HEIC ir pasukta nuotrauka turi veikti; ko negalima patikrinti čia – bandymo žingsniai savininkui.
- **Kaina:** vienos nuotraukos kainos įvertis prieš kodą, žetonai ir kaina registruojami `ai_usage`; modelių palyginimas su savininko pasvertais patiekalais.
- **1.6c (ekranai) – sujungta (#17), vėliau papildyta (žr. A, B ir kitus punktus žemiau):** mygtukas „Fotografuoti“ Dienoje ir Įrašyti; sutikimas (vieną kartą, naršyklėje); kamera ir galerija, pastaba neprivaloma; nuotrauka sumažinama, pasukama ir be EXIF/vietos; laukimas su „Atšaukti“; ryšio klaida – tas pats `request_id`, nauja nuotrauka – naujas; peržiūra su „Reikia pasirinkti“, įspėjimais, paslėptais riebalais, keitimu/pridėjimu/šalinimu; „Patikrinta“ tik su produktu + „Pasvėriau“ + gramais; vienas `log_meal` su vienu `batch_id`; „Atšaukti“ visam valgiui; būsenos (AI neįjungtas, kreditai, ribos, neatpažinta, per ilgai). Migracijos nėra.
- **A (po pirmo tikro bandymo): „Kiek suvalgiau“, dienos tikslai, AI kainos skaitiklis.** A-1 (migracija `ai_eaten_fraction`) sujungta ir pritaikyta (PR 18). **A-2 (ekranai) – sujungta (PR 19):** „Kiek suvalgiau“ (Viskas/¾/½/¼) peržiūroje; kcal ir baltymų dienos tikslas Profilyje; Diena rodo, kiek liko (su pastaba, kai skaičius nepilnas); mėnesio AI kaina Profilyje iš `ai_usage` (su nepavykusiais kvietimais, jei kainavo). Migracijos nėra.
- **B (savi produktai): B-1 (migracija `own_foods`) – sujungta (#20) ir pritaikyta.** `foods` gauna vertės kilmę (etiketė / ranka / AI spėjimas), etiketės varnelės laiką ir „sausas / paruoštas“; `log_meal` priima savo `food_id`; `ai_usage.kind` leidžia `label`. B-2 (serverio funkcijos: savi produktai AI sąraše, etiketės skaitymas) – sujungta ir paskelbta. **B-3 (ekranai: pridėti savo produktą nuotrauka ar ranka, taisyti, ištrinti, „Mano“ visur) – sujungta (PR #22) ir paskelbta. Laukia savininko bandymo telefone su tikromis etiketėmis; nauja užduotis nepradėta.**
- **Etiketės skaičių patikra (D) – sujungta (#80):** perskaitytos etiketės skaičiai tikrinami prieš išsaugant (`src/domain/label-check.ts`): baltymai + riebalai + angliavandeniai (+ skaidulos) negali viršyti 100 g / 100 ml, cukrūs ≤ angliavandeniai, sotieji ≤ riebalai, kcal pagal makroelementus ir kcal pagal kJ. Abejotini laukai pažymimi ir reikia pataisyti arba pažymėti „Viską patikrinau“; kcal neatitikimas tik įspėja. Be migracijos, be funkcijos pakeitimų. Taisyklės ir ribos – `SPRENDIMAI.md`.
- **Baigta, kai:** nuotrauka telefone tampa teisingu įrašu po patvirtinimo; be rakto ar be kreditų – aiški klaida be programos lūžio; kito naudotojo duomenys nepasiekiami.

### [~] 1.7 Patarėjas: savaitinis tikslų perskaičiavimas ir savaitės apžvalga (A2, A5) – pradėta 2026-12-27
- **Eilė (3 PR, savininko patvirtinta 2026-12-27; visi be migracijos, nė vienas nejungiamas be patvirtinimo):** PR 1 – tik domenas (`src/domain/adapt.ts`, `week-review.ts`, `intake-days.ts`, sakiniai `lt.advisor`, testai) – sujungtas (#69); PR 2 – sujungtas (#70): A2 ekranas Pokytyje (duomenų skaitymas, kortelė „Siūlomas naujas tikslas“ su priežastimi, patvirtinimas = nauja `targets` eilutė su `source='auto'`, `reason`, `inputs`; „Atmesti“ tik įrenginyje); PR 3 – **PR atidarytas, laukia savininko patvirtinimo; laukia telefono bandymo (1.7 žymima baigta tik savininkui išbandžius)**: A5 kortelė „Savaitės apžvalga“ Pokytyje (virš A2 kortelės): savaitės datos, viena tendencija, viena problema, vienas veiksmas, „Kaip skaičiuota“ su skaičiais; nieko neįrašo į DB.
- **A2 (formulė, ne AI):** sąnaudos = vidutinis suvartojimas − svorio tendencijos pokytis × 7 700 / dienų skaičius; langas 28 dienos (jei ≥ 20 įskaičiuotų dienų), kitaip 14 (jei ≥ 10); svoris – ≥ 4 svėrimo dienos, tarp pirmos ir paskutinės ≥ 10 dienų ir svoris iš dienos prieš langą; naujas tikslas = A1 taisyklė su išmatuotomis sąnaudomis; ribos: ≤ 1 % per savaitę, ne mažiau ramybės energijos, 500…10 000 kcal; vienu žingsniu ne daugiau ±150 kcal; skirtumas < 50 kcal = „tikslas tinka“; ne anksčiau kaip 7 dienos po dabartinio tikslo pradžios. Rankinio tikslo baltymai nekeičiami, keičiasi kcal (riebalai 25 %, angliavandeniai – likutis).
- **„Pilna diena“:** neįskaičiuojama, jei daugiau nei 10 % jos įrašų be kcal arba yra tik vienas įrašas, mažesnis nei 500 kcal, arba visos dienos žinomos kcal sudaro mažiau nei 200 (pvz. kava ir arbata; savininko papildymas 2026-12-27), arba įrašų nėra. Tikros mažo suvartojimo dienos įskaičiuojamos. Priežastis visada parašo, kiek dienų neįskaičiuota ir dėl ko.
- **A5 (be AI):** vienas pokytis (svorio tendencija savaitę lyginant su tikslu), viena problema pagal fiksuotą eilę (per mažai duomenų → kcal > 10 % nuo tikslo → baltymai < 90 % → > 20 % įrašų be kcal → vanduo < 70 %), vienas veiksmas iš šablono su skaičiumi. Savaitė – paskutinė pilna pirmadienis–sekmadienis (Vilniaus laiku), rodoma nuo pirmadienio 00:00. **Kiekviena diena lyginama su TĄ DIENĄ galiojusiu tikslu** (`targets.valid_from ≤ diena`), savaitės rodiklis – dienų nuokrypių nuo savo tikslo vidurkis (savininko sprendimas 2026-12-28); jei savaitėje galiojo keli tikslai, „Kaip skaičiuota“ juos išvardija.
- **Migracijos nenumatoma:** `targets.reason`, `source`, `inputs` jau yra; suvartojimas skaitomas iš `log_entries`; „Atmesti“ prisimenama tik įrenginyje. **PR 2:** tikri `targets` stulpeliai patikrinti pagal migracijas (`authenticated` turi `select, insert` visoms lentelės stulpeliams, `reason` be ilgio ribos, `source` auto/manual, `inputs` ≤ 2 000 simbolių): migracijos nereikia.
- **Baigta, kai:** savininkas telefone pamato siūlomą tikslą su priežastimi ir patvirtina; per mažai duomenų – aiškiai pasakyta ko trūksta ir nieko nesiūloma; savaitės apžvalga rodo vieną pokytį, vieną problemą ir vieną veiksmą.

### [ ] 1.8 Įrašo taisymas tekstu (savininko „B“) – vykdoma KARTU SU UI.4 (eilėje „UI.4 + 1.8“)
- **Viena vieta darbui:** 1.8 ir UI.4 „Taisyti“ yra tas pats darbas, todėl daromi kartu viename eilės žingsnyje (UI.4 + 1.8); šis aprašas lieka kaip 1.8 reikalavimai, ekrano dalis aprašyta UI.4.
- Dienoje atidarai įrašą ir spaudi „Patikslinti tekstu“; įrašai rašomas pataisymas (pvz. „tai buvo bulvytės fri, ne virtos“). AI grąžina pakeistą TĄ PATĮ eilutę (produktas, kiekis), rodoma „prieš / po“ (pavadinimas, kiekis, kcal, B/R/A, būsena Patikrinta / Įvertinta / Neaišku), mygtukai „Taikyti“ ir „Atmesti“; po taikymo pranešimas su „Atšaukti“ (grąžina ankstesnę eilutę).
- Taikoma tik naudotojui patvirtinus. Vertės lieka įrašo kopija (CLAUDE.md): kopijuojamos iš naujai pasirinkto produkto, senos kitų įrašų vertės nekeičiamos. Pataisymas skaičiuojamas į AI dienos ir mėnesio ribas kaip kita užklausa; tos pačios taisyklės kaip kituose AI keliuose (sąrašo produktas tik to paties maisto IR to paties paruošimo, „Neaišku“ be atitikmens).
- Mygtukas „Taisyti“ gyvena UI.4 įrašo veiksmų lape (ne atskirame ekrane); darbas vykdomas kartu su UI.4.
- **Migracijos nenumatoma (patikrinta skaitant kodą):** `authenticated` jau turi `update` teisę į `log_entries` vertės stulpelius (`20261218090000_food_model.sql`, `grant update (… grams, kcal_per100 …)`), o `updateEntry` (`src/data/diary.ts`) jau taiso įrašą; reikia tik naujo AI režimo (`photo-log`, kaip „patikslinimas“) ir ekrano. Jei darant paaiškėtų, kad stulpelio teisės trūksta, migracija eina atskiru PR.
- **Baigta, kai:** e2e: atidaromas įrašas, pataisoma tekstu, matoma prieš / po, „Taikyti“ pakeičia tik tą įrašą, „Atmesti“ nieko nekeičia, „Atšaukti“ grąžina; vienetų testai (kopijos taisyklė, limitai); nė viena kita diena ar įrašas nepasikeičia.

### [~] 1.9 Produktų bazės plėtimas – planas patvirtintas (2026-12-29); PR 1 (schema) #81, PR 2 (kodas ir CSV) #82, PR 3 (duomenų migracijos) #83 ir PR 3b (photo-log tik `common`) #84 SUJUNGTI; visos 8 migracijos PRITAIKYTOS tikroje bazėje 2026-12-30
- **Problema:** dabar bazėje tik 76 USDA produktai, todėl dažni patiekalai (bulvytės fri, padažai, mėsainiai, populiarūs lietuviški ir greito maisto produktai) neranda atitikmens ir lieka „Neaišku“.
- **PIRMAS ŽINGSNIS – PLANAS, ne kodas.** Planas aprašo: (1) šaltinius ir licencijas: USDA FoodData Central (viešas, be apribojimų), Open Food Facts (atskirai, su šaltiniu ir licencija pagal CLAUDE.md, nemaišyti su savais), kiti (pvz. valstybiniai lentelių rinkiniai) – tik su aiškia licencija; (2) kiek produktų ir kuriuos (dažniausi LT ir greito maisto); (3) kaip saugomas paruošimo būdas (žalias / virtas / kepta / gruzdinta / paniruota – lauku, ne pavadinimo žodžiais; sąsaja su `food-states.ts`); (4) kaip neišpūsti AI užklausos: paieška pagal tekstą prieš AI (į užklausą eina tik keli tinkami kandidatai), o ne visas sąrašas; (5) kainą (AI žetonai, saugykla, darbo apimtis) ir migracijų poreikį.
- Pradėti tik savininkui pritarus planui. **Savininkas planą patvirtino (2026-12-29).** Etapai (maži PR):
  - [x] PR 1 – schema, PR #81 (sujungtas): migracijos `20270108090000_reference_foods_expand.sql` (nauji `reference_foods` stulpeliai `prep`, `data_type`, `common`, `name_reviewed`, `food_group`, `composition`; trigramų paieškos indeksas) ir `20270108090100_reference_data_prep.sql` (76 esamų produktų užpildymas); testai. Duomenų nekeičia, programa nekeičiama. Abi įprastos; **pritaikytos tikroje bazėje 2026-12-30** (kartu su #83, per „Migracijos į tikrą bazę“ po šviežios kopijos, run 52719701231, success).
  - [x] PR 2 – importo ir atrankos kodas, PR #82 (sujungtas; be migracijų ir be duomenų bazės keitimų): CC0 licencija patikrinta FDC dokumentacijoje (`data/usda/SOURCES.md`); atranka `scripts/usda/select-stage1.mjs` iš ranka sudaryto sąrašo (762 produktai: Foundation 22, SR Legacy 620, FNDDS 120), paruošimo būdo nustatymas `src/domain/usda-prep.ts`, lietuviški pavadinimai, kokybės patikra su `label-check`, 32 lietuviški patiekalai `src/domain/lt-dishes.ts`, CSV rezultatai `data/usda/`, testai.
  - [x] PR 3 – 1 etapo duomenų migracijos, PR #83 (sujungtas; **pritaikytos tikroje bazėje 2026-12-30**, visos 8 kartu su #81: reference_foods 870, common 265, composed 32, data_type null 0, name_reviewed 163): 762 USDA produktai 4 failais (`20270109090100..03_reference_data_stage1_01..04.sql`) ir 32 sudaryti lietuviški patiekalai (`20270109090104_reference_data_stage1_composed.sql`), generuojami `scripts/usda/make-stage1-migrations.mjs` iš `data/usda/stage1-foods.csv` ir `composed.csv`; mažas funkcijų pakeitimas `20270109091000_composed_estimated_cap.sql` (sudėtinis patiekalas niekada „Patikrinta“). Savininko 55 pavadinimai pritaikyti (`name_reviewed = true`), kiti 17 abejotini lieka `false`. Testai: `supabase/tests/reference_data_stage1.sql`, `composed_cap.sql`, `src/__tests__/usda-stage1-migrations.test.ts`.
  - [x] PR 3b – photo-log AI sąrašas tik `common` (paruošimas iš stulpelio `prep`, `food-states.ts` tik atsarginis; jei stulpelių nėra ar nėra `common` eilučių – senas elgesys): PR #84, sujungtas ir funkcija paskelbta prieš migracijas (veikė atsarginis variantas); migracijos pritaikytos 2026-12-30, todėl dabar turi rodyti `catalog_mode = common` (~265). Be migracijų. Žurnalo patikra – laukia savininko bandomojo įrašo.
    Seniau suplanuota PR 3 apimtis (palikta kaip nuoroda):
  - [ ] PR 4 – `photo-log` hibridas: AI VISADA grąžina `search_terms` ir `prep`, net kai parenka `catalog_number` iš dažnų sąrašo; serveris tikrina parinkto produkto `prep` pagal stulpelį (nesutampa – ieško pagal `search_terms` + `prep`); antras AI žingsnis tik kai keli panašūs kandidatai; tas pats kelias nuotraukoms ir tekstui; naujos schemos registruojamos `schemas.ts` ir tikrinamos taisyklių testu; žurnale skaitliukai: kiek užklausų ėjo per paiešką, kiek per antrą žingsnį, kiek baigėsi „Neaišku“. Serveris kiekvienai užklausai prie AI sąrašo prideda to naudotojo ~30 dažniausiai per paskutines 60 d. įrašytų `reference_foods` (iš jo `log_entries`, jo teisėmis, per RLS), be dublikatų su `common`; kešas: bendra dalis lieka talpinama, naudotojo dalis eina po jos; testas su netikrais duomenimis.
  - [ ] PR 5 – ekranai (paieška, „nepatikrintas pavadinimas“, pavadinimo taisymas programoje).
  - [ ] PR 6 – matavimas po 2 savaičių pagal žurnalo skaitliukus (nauda: kiek „Neaišku“ sumažėjo).
  - [ ] Gėrimai (ml ≠ g) – atidėta: gėrimai ir kiti skysčiai į 1 etapą neįtraukti, nes `reference_foods` neturi ml vieneto (tik 100 g, žr. SPRENDIMAI 1.3b). Atidėta 29 eilutės (`data/usda/deferred.csv`, priežastis „needs ml basis for reference foods“). Reikia atskiros užduoties: `basis` stulpelis `reference_foods` ir ml kelias (AI, įrašai, paieška).
- **Baigta, kai:** visi 6 PR sujungti, produktų bazėje ~600–900 produktų, ir po 2 savaičių matavimo savininkas mato naudą.

### [ ] 1.10 Bendra produktų bazė (savininko sprendimai 2026-12-30) – PIRMIAUSIA TIK PLANAS
- **Kelias:** kodas nerastas → etiketės nuotrauka (AI + esama `label-check`) → naudotojas patvirtina → produktas įrašomas į BENDRĄ bazę su brūkšniniu kodu; kitą kartą randamas visiems naudotojams pagal kodą ir paieškoje.
- **Paieškos tvarka:** savi produktai → bendra bazė → `reference_foods` → Open Food Facts.
- **Teisės ir privatumas:** rašoma tik per serverio funkciją; skaito visi prisijungę. Saugomi tik produkto duomenys; kas pridėjo – saugoma, bet kitiems nerodoma; kas ir kada valgė – niekada.
- **Būsena:** laukia (žyma Įvertinta) / patvirtinta (Patikrinta). Kol kas moderatorius – savininkas (patvirtina vienu mygtuku); vėliau automatinis patvirtinimas, kai tas pačias vertes patvirtina 2+ naudotojai. „Pranešti apie klaidą“, piktnaudžiavimo ribos.
- **Open Food Facts atskirai:** OFF įrašų ir nuotraukų NEKOPIJUOTI į bendrą bazę (ODbL reikalautų atverti visą mūsų bazę); prie OFF produktų rodoma „Šaltinis: Open Food Facts“; OFF produkto klaidos pataisa į mūsų bazę neina (įvesti iš naujo nuo etiketės). Siuntimas į OFF atidėtas.
- **Prieš įleidžiant kitus naudotojus:** naudojimo sąlygos ir privatumo politika.
- **Reikės migracijos** (nauja lentelė, RLS, testas, kad kitas naudotojas nemato pridėjusio asmens). Pirmiausia planas ir savininko patvirtinimas; kodo ir migracijos dar nėra. Eilėje po UI.4 + 1.8.

## UI grupė. Vizualinis atnaujinimas (stilius B „Sportiška ir tiksli“, savininko patvirtintas 2026-12-29)

> Eilė: UI.1 → UI.2 → UI.3 → UI.4. Viena užduotis vienu metu; kitą pradėti tik savininkui leidus. Visos be duomenų bazės migracijų.

### [~] UI.1 Dizaino pagrindas – PR 1 (pagrindas, `/dizainas`) SUJUNGTAS (#73); PR 2a (komponentai ir ikonos, Diena su žiedu ir B/R/A juostomis) SUJUNGTAS (#76); PR 2b (likę ekranai, senų ženklų „✓ ⚠“ pašalinimas, senos paletės `colors.ts`/`use-theme.ts` sluoksnio šalinimas, žinomų išimčių sąrašas ištuštintas, tamsios temos kontrasto tikrinimas) SUJUNGTAS (#77); užduotis bus [x] tik savininkui patvirtinus telefone
- Tokenai `src/theme/` (šviesi ir tamsi pagal telefono nustatymą), šriftai (Space Grotesk, Inter, JetBrains Mono), ikonos (viena biblioteka, vienas `Icon` komponentas), bendri komponentai, peržiūros ekranas `/dizainas`, `docs/BRANDBOOK.md`; esami ekranai perjungiami į naujus tokenus ir komponentus be išdėstymo keitimo.
- **Baigta, kai:** kontrasto testas žalias abiem temoms, jokių spalvų kode už `src/theme`, peržiūros ekranas matomas 360 px abiem temomis, esami e2e žali.

### [~] UI.2 Nauja Diena – skaidoma į PR 1–4 (savininko sprendimas 2026-12-30)
- **Skaidymas:**
  - **PR 1 (padaryta, #87):** du Dienos viršaus variantai peržiūrai puslapyje `/dizainas` (A – 4 plytelės, B – kcal plytelė ir 3 maži žiedai), tie patys išgalvoti pavyzdžiai, šviesi ir tamsi tema, ekrano nuotraukos `docs/review/ui2/`. **Savininko pasirinkimas 2026-12-30: B** (kcal plytelė ir 3 maži žiedai B/R/A); variantas A pašalintas, `/dizainas` rodo tik B („Dienos viršus (UI.2)“).
  - **PR 2 (padaryta, #88):** tikra Diena su variantu B: kompaktiškas viršus (kcal plytelė ir 3 žiedai su tikromis dienos sumomis ir tikslu), paspaudus plytelę ar žiedą – lapas „Detalės“ (didelis žiedas, B/R/A juostos, „Liko / Viršyta“, pastabos apie nepilnus duomenis, „Dienos sumos“); įrašų sąrašas matomas be slinkimo 360 × 800 (valgiai iškart po viršaus ir „Fotografuoti / Aprašyti tekstu“; vanduo ir kopijavimo mygtukai – po valgiais iki PR 3); dienų perjungimas braukiant (ne nuo ekrano krašto, ne toliau nei šiandien; rodyklės ‹ › ir datos mygtukas lieka). Be migracijų.
  - **PR 3 (skaidoma, savininko sprendimas 2026-12-30):** navigacija ir Dienos turinys: 4 skirtukai (Diena, Produktai, Pokytis, Profilis) su centriniu „+“ (skirtukas „Įrašyti“ išnyksta; „+“ kol kas atidaro esamą įrašymą, lapai – UI.3; palaikymas „+“ → kamera – UI.3c), valgiai grupėmis su sumomis, vandens ir svorio plytelės. Jei PR 3 išaugtų virš ~60 failų – skaidyti į 3a (navigacija ir „+“) ir 3b (valgių grupės, vandens ir svorio plytelės).
  - **[padaryta PR 3a, #89] 3a – navigacija:** 4 skirtukai (Diena, Produktai, Pokytis, Profilis) ir centrinis „+“ (veiksmas, ne skirtukas: apskritas, niekada neaktyvus, atidaro esamą įrašymą nuo šiandienos ir valgio pagal laiką); įrašymo ekrane viršuje „Uždaryti“, grąžina į ankstesnį skirtuką (Dieną, jei tokio nėra); telefono „atgal“ taip pat grąžina. Be migracijų. **3b (valgių grupės su sumomis, vandens ir svorio plytelės) – dar nepradėta, tik savininkui leidus.**
  - **[padaryta PR 3b, #90] 3b – Dienos turinys:** valgių sumos (kcal, B/R/A, „žinoma N iš M“, nežinoma „–“), vandens ir svorio plytelės po valgiais (vanduo atidaro esamą vandens kortelę kaip detalų vaizdą, svoris – svorio formą lape), „+“ pavadinimas „Naujas įrašas“, viena Dienos versija (bandymų aplinka rodo tą patį ekraną su pavyzdiniais duomenimis), pavyzdinių duomenų užrašas vienas. Be migracijų.
  - **[padaryta PR 4, #91] PR 4 – kortelės ir UI.1 pastebėjimai:** „Tvarkyti korteles“ (lapas apačioje: kiekvienai kortelei „Rodoma/Paslėpta“ ir ▲ ▼, „Atkurti numatytąją tvarką“; saugoma tik šiame įrenginyje). Tvarkomos: vanduo, svoris, „Daugiau maistinių medžiagų“, „Dienos kopijavimas“; numatyta tvarka – valgiai → vanduo ir svoris → daugiau maistinių medžiagų → kopijavimas. Visada rodoma: viršus, „Fotografuoti / Aprašyti tekstu“, valgiai (su „Kopijuoti į…“ mygtukais – jie pereis į UI.4 meniu) ir visi įspėjimai (klaidos, „tikslas nenustatytas“, „Nepatikrinta“). UI.1 pastebėjimai: neaktyvus mygtukas pilkas su punktyriniu rėmeliu ir užrašu ≥4,5:1 (ne permatomas laimas), viena „Naujas receptas“ tuščioje būsenoje, „ℹ“/„↻“ pakeisti `Icon`, svorio lape data vienoje eilutėje. Be migracijų. **UI.2 lieka `[~]`, kol savininkas patvirtins telefone.**
- **Pradėti nuo šių savininko pastebėjimų (iš UI.1 peržiūros):**
  - Neaktyvus pagrindinis mygtukas šviesioje temoje (pvz. „SIŲSTI ATPAŽINIMUI“ tuščiu lauku, „PATIKSLINTI“): užrašas per blyškus. Neaktyvus mygtukas: užrašas ≥4,5:1 su savo fonu, bet aiškiai skiriasi nuo aktyvaus (pvz. neutralus fonas be laimo, ne permatomas laimas); testas abiem temomis.
  - Receptų tuščioje būsenoje du vienodi „NAUJAS RECEPTAS“ mygtukai: palikti vieną.
  - Tekstiniai prefiksai „ℹ“ ir „↻“ (patarėjo savaitės apžvalgoje, mano produkto formoje) pakeisti `Icon`. „•“ sąrašuose ir „≤“ matematiniame kontekste lieka; „→“ eilutės viduryje lieka.
  - **[padaryta PR 2, #88] Kompaktiška Dienos viršutinė dalis (savininko pastaba iš 0xCal palyginimo; pasirinkta B):** dabar kcal žiedas užima ~pusę ekrano – per daug. Antraštė „Šiandien“, po ja viena eilutė iš 4 mažų plytelių kcal / A / B / R („suvalgyta / tikslas“, plonas progreso brūkšnys arba mažas žiedas). Įrašų sąrašas matomas be slinkimo 360 px. Paspaudus plytelę – detalės su dideliu žiedu. Išlaikyti: viršijimas % kita spalva + ikona, tekstas niekada neišlenda, „žinoma N %“. Savininkas pasirinko variantą B (3 maži žiedai).
  - **[padaryta PR 2, #88] Dienų perjungimas braukiant:** į dešinę – praėjusi diena, į kairę – kita, ne toliau nei šiandien. Braukimas skaičiuojamas tik jei pradėtas ne nuo ekrano krašto (Safari „atgal“ gestas). Rodyklės ‹ › ir datos mygtukas lieka.
- Dienos kortelių rodymas / slėpimas ir tvarka („Tvarkyti korteles“, kaip 0xCal „Customise“).
- Suvestinė (kcal žiedas ir B/R/A juostos), valgiai grupėmis su sumomis, vandens ir svorio plytelės, 4 skirtukai (Diena, Produktai, Pokytis, Profilis) ir centrinis „+“ (skirtukas „Įrašyti“ išnyksta).
- **Baigta, kai:** Dienos ekranas veikia su tikrais duomenimis abiem temomis, e2e atnaujinti.

### [ ] UI.3 Įrašymas lapais iš apačios – skaidoma į PR 3a–3d
- **Skaidymas (savininko sprendimas 2026-12-30; kiekvienas PR atskiras, jungiamas tik savininkui parašius „jungti #N“):**
  - **3a (serveris, `photo-log`):** AI visada grupuoja vienos lėkštės dalis į vieną patiekalą (`dish`): mėsa/žuvis, garnyras ir padažas – atskiros dalys iš bazės; laukas `summary` – vienas lietuviškas sakinys, ką ir kiek prielaidavo (pvz. „Vištienos troškinys su ryžiais ir salotomis, ~450 g“). Nuotraukoms ir tekstui. Schemos registruojamos `schemas.ts`, taisyklių testas (`ai-schemas.test.ts`).
  - **3b (rezultato lapas):** viršuje sakinys ir miniatiūra dešinėje; suskleista – viena eilutė kcal/A/R/B ir „N produktai ›“; išskleista – kiekviena dalis: pavadinimas, po juo žyma su ikona (Patikrinta / Įvertinta / Neaišku), dešinėje „− g +“ ir kcal; „+ Pridėti produktą“, „Suskleisti“; eilutė „Iš viso“ (A/R/B smulkiai, didelis kcal); apačioje patikslinimo laukas ir patvirtinimo mygtukas. Suskleista ir išskleista suma visada iš tų pačių dalių. Paspaudus žymą Įvertinta/Neaišku – paieška bazėje ir dalies pakeitimas produktu, žyma tampa Patikrinta, sumos perskaičiuojamos. Klaviatūra neatsidaro automatiškai.
  - **3c (viena kamera):** vienas kameros ekranas gyvai atpažįsta brūkšninį kodą (rado – produktas iš kodo), o fotografavimo mygtukas – patiekalo/etiketės nuotrauka AI. Palaikius „+“ – iš karto kamera. Mastelio objektas (šakutė, lėkštė) AI nurodymuose. LiDAR – tik į Idėjas native versijai.
  - **3d („Kiek?“ lapas):** greiti 30/50/100/150/200 g.
- Žemiau – bendras UI.3 turinys (3a–3d dalys jame nurodytos aukščiau).
- **Perkelta iš UI.1 peržiūros:** skenavimo klaidos („nėra ryšio“) būsenoje du ryškūs laimo mygtukai („Bandyti dar kartą“, „Įvesti ranka“): palikti vieną pagrindinį. Pavadinimo laukai mano produkto ir recepto formose yra vienos eilutės (60 simbolių pavadinimas slenka lauke): padaryti kelių eilučių arba aiškiai rodyti visą tekstą.
- „+“ lapas (teksto laukas, Nuotrauka/Kodas/Paieška, valgis ir laikas, Dažni/Neseniai/Receptai); AI rezultato lapas (miniatiūra, didelis kcal, B/R/A, vienas sakinys „Supratau…“, sudėtis su − g +, patikslinimas, vienas pagrindinis mygtukas); „Kiek?“ lapas (greiti 50/100/150/200 g ir porcija, skaičiuoklis, 4 vertės).
- **AI atsakyme naujas laukas „summary“** – vienas trumpas lietuviškas sakinys, ką ir kokį kiekį AI prielaidavo (pvz. „1 pakelis ~18 g sauso mišinio, paruošta su ~200 ml vandens“); rodomas peržiūroje virš sąrašo. Schema registruojama `supabase/functions/photo-log/schemas.ts` ir tikrinama taisyklių testu (`src/__tests__/ai-schemas.test.ts`). Čia tik užduoties pastaba, kodo dar nėra.
- **Baigta, kai:** visi įrašymo keliai (tekstas, nuotrauka, kodas, paieška) veikia per lapus.

### [ ] UI.4 Įrašo veiksmų lapas ir kopijavimo kalendorius
- **Vykdoma KARTU SU 1.8 (eilėje „UI.4 + 1.8“).**
- Paspaudus įrašą: taisyti, kopijuoti į kitą dieną, perkelti, išsaugoti kaip receptą, ištrinti su „Atšaukti“; kopijavimo kalendorius su kiekvienos dienos kcal.
- **Įrašo meniu (palaikius įrašą):** Taisyti, Kopijuoti, Perkelti, Išsaugoti kaip receptą, Ištrinti. **Taisyti** atidaro tą patį rezultato lapą (UI.3b) su maža fiksuota nuotrauka ir patikslinimo lauku (tekstu pataisymas pagal 1.8). **Kopijuoti / Perkelti** – kalendorius su kiekvienos dienos kcal.
- **ATVIRA savininko sprendimui (klausti PRIEŠ UI.4):** ar rodyti nuotraukos miniatiūrą prie įrašo (~30 KB, privati saugykla; reikėtų migracijos, nes dabar nuotrauka nesaugoma).
- Pabaigoje pašalinti `/dizainas` ir nuorodą „Dizaino peržiūra“ Profilio apačioje (savininko sprendimas 2026-12-29).
- **Baigta, kai:** visi veiksmai veikia, ištrynimas atšaukiamas, e2e žali.

## 2 etapas. AI per prenumeratą

### [-] 2.1 EAT jungtis (MCP) – atidėta
- Supabase Edge Function su OAuth 2.1, dinamine klientų registracija ir sutikimo puslapiu `/oauth/consent`.
- Vadovas: https://supabase.com/docs/guides/ai-tools/byo-mcp
- Įrankiai: `find_food`, `log_meal`, `correct_entry`, `undo_last`, `get_day`, `log_weight`.
- `log_meal` turi unikalų užklausos raktą, kad pakartojimas nesukurtų dublikato. Serveris tikrina visus gramus ir datas.
- **Baigta, kai:** neprisijungęs kvietimas gauna 401, kito naudotojo duomenys nepasiekiami, o MCP Inspector iškviečia visus įrankius.

### [ ] 2.2 Registravimas iš Claude (R1, R2)
- Įrankių aprašymai ir Claude projekto instrukcija: grąžinti produktus, gramus, ribas, paruošimą ir patikimumą; klausti daugiausia vieno klausimo.
- Žymos „Patikrinta“, „Įvertinta“, „Neaišku“ ir pataisymų atmintis.
- **R2 „Aprašymas tekstu“ (programoje, mygtukas „Aprašyti tekstu“):** 3 dalys.
  - [x] PR 1 (#52) – duomenų bazė (`20261230090000_text_log.sql`): pritaikyta 2026-12-23 (19 iš 19 migracijų).
  - [x] PR 2 (#53) – tekstas be paieškos internete (funkcija `photo-log` režimas `text`, kelios dienos ir valgiai viename tekste iki 1000 simbolių, patikrinimas pagal dieną ir valgį, „Nufotografuoti etiketę“): sujungta.
  - [x] PR 2b (#54) – greitas „Pridėti“ (nepasirinktos eilutės neblokuoja: „Įvertinta“ arba „Neaišku“) ir „Patikslinti“ (nuotrauka ir tekstas; pataisytos eilutės nekeičiamos): sujungta. Be migracijos; po sujungimo funkcija paskelbiama automatiškai.
  - [x] PR 2c (#55) – migracija `20261231090000_dish_group.sql`: patiekalo pavadinimas ir patiekalo id įrašuose (`log_meal`, `copy_entries`; įprasta, tik papildo): pritaikyta 2026-12-23 (20 iš 20 migracijų).
  - [ ] PR 2d – patiekalas. Skaidoma į dvi dalis (be migracijų; 2d-1 sujungtas #56):
    - [x] 2d-1 (#56) – DI grąžina patiekalą (`dish_name` prie dalių, nuotrauka ir tekstas), peržiūros ekrane patiekalo kortelė (pavadinimas, bendras svoris, kcal, B/R/A, silpniausias patikimumas, „Rodyti sudėtį“), „Pridėti“ įrašo dalis su tuo pačiu `dish_id` ir pavadinimu: sujungta, funkcija `photo-log` paskelbta.
    - [x] 2d-2 (#57, sujungta) – Dienoje viena išskleidžiama patiekalo eilutė (sumos iš dalių, „Žinoma X iš Y dalių“, silpniausia žyma žodžiais, „Rodyti sudėtį“), trynimas ir „Atšaukti“ visam patiekalui (po vieną užklausą), „Išsaugoti kaip receptą“ patiekalo kortelėje ir Dienos eilutėje (per `save_recipe`; dalis tik su AI įverčiu, gėrimas ar be gramų ingredientu būti negali – pasirinkti produktą arba aiškiai „Be šių eilučių“).
  - [ ] PR 3 – paieška internete firminiams produktams (leisti tik circlek.lt, mcdonalds.lt, hesburger.lt, kfc.lt, lidl.lt, rimi.lt, barbora.lt; riba 10 paieškų per dieną; vertės tik „Neaišku“ su šaltinio nuoroda; `'web'` į `src/domain/own-food.ts`): vėliau, kai savininkas įjungs „Web search“ Anthropic konsolėje ir pasakys.
- **Baigta, kai:** nuotrauka iš Claude programėlės telefone tampa teisingu EAT įrašu.

### [ ] 2.3 Etiketė, įklijavimas ir ChatGPT (R4)
- **Baigta, kai:** etiketės vertės patvirtinamos prieš išsaugant, netinkamas įklijuotas tekstas duoda aiškią klaidą, o ChatGPT įrašymas išbandytas ir rezultatas užrašytas.

## 3 etapas. Tikslumo bandymas

### [ ] 3.1 50 pasvertų patiekalų testas
- Palyginami tikri ir AI įvertinti gramai bei kcal, prieš pataisymą ir po vieno pataisymo.
- **Baigta, kai:** vidutinė absoliuti paklaida ne didesnė kaip 20 % ir 10 %. Jei didesnė, pirma taisomas registravimas.

4–7 etapų užduotys bus suskaidytos po 3 etapo.

## Idėjos (nepradėta; ypač native versijai)
- Braukimas žemyn atidaro kamerą (naršyklėje konfliktuoja su puslapio atnaujinimu braukiant žemyn, todėl tinka tik native programėlei).
- Telefono pradžios ekrano valdiklis (widget) su dienos kcal ir greitu „Fotografuoti“.
- Gėrimai gali automatiškai pridėti savo ml prie vandens skaitiklio (su nustatymu: įjungta / išjungta). Papildymas (2026-12-30): gėrimai įskaičiuojami į vandenį (ml) ir kofeiną, su nustatymu.
- LiDAR porcijos dydžiui įvertinti (tik native versijai).
