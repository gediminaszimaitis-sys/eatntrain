# Užduotys

Būsenos: `[ ]` nepradėta, `[~]` daroma, `[x]` savininko patvirtinta. Viena užduotis – viena šaka.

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

> **Eiliškumo pakeitimas (2026-12-18, savininko sprendimas).** Dabar: 1.2 PR 3 (įrašymas ir tikra Diena), iškart po jo – 1.6 „Fotografuoti“ pačioje EAT. **Atidėta:** 1.2 PR 2 (likę produktai) ir PR 4–7, 1.3 (brūkšninis kodas), 1.5 (ChatGPT istorija), 2.1 (Claude jungtis/MCP). Atidėtų užduočių turinys nekeičiamas, jos laukia savininko nurodymo.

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

### [-] 1.3 Brūkšninis kodas (R3) – atidėta
- Open Food Facts pagal API taisykles: savas User-Agent, užklausų ribos, vietinė kopija.
- **Baigta, kai:** 10 savininko produktų nuskenuota telefonu; nerastas kodas leidžia sukurti savo produktą.

### [ ] 1.4 Tikslai, vanduo, svoris, eksportas ir kopija (A1, G3, G7)
- **Baigta, kai:** CSV eksportas atitinka bazę, o duomenų atkūrimas iš kopijos išbandytas.

### [-] 1.5 ChatGPT istorijos importas – atidėta
- Formatas aprašytas SPEC. Failai tik `private/`. Pirma peržiūra ir klaidų sąrašas, tada įkėlimas.
- **Baigta, kai:** pakartotas importas nesukuria dublikatų, o dienų sumos sutampa su CSV.

### [ ] 1.6 „Fotografuoti“ pačioje EAT (R1, R4)
- Mygtukas „Fotografuoti“ EAT programoje: nuotrauka (patiekalas arba etiketė) siunčiama į Supabase Edge Function, ši kviečia AI (Claude API) ir grąžina **produktus ir gramus** – ne maistines vertes. Vertes skaičiuoja serveris iš duomenų bazės. Produkto, kurio bazėje nėra, AI įvertis leidžiamas tik su žyma „Neaišku“. Rezultatas rodomas peržiūrai ir įrašomas tik naudotojui patvirtinus, per PR 3 įrašymo funkciją (visi arba nė vienas).
- **AI tiekėjas ir modelis lengvai keičiami:** vienas konfigūracijos taškas (tiekėjo adapteris + modelio pavadinimas serverio konfigūracijoje, ne programoje); pradinis modelis – Claude Sonnet 5.5. Apmokama iš savininko Claude Max plano API kreditų.
- **Raktas** laikomas tik Supabase Edge Function paslaptyse (Supabase Secrets): niekada programoje, git ar pokalbyje. Savininkas jį įveda pats; pokalbyje jo neprašoma. Funkcija tikrina prisijungimą, riboja nuotraukos dydį ir užklausų skaičių per dieną.
- Nuotrauka po apdorojimo nelaikoma (nebent savininkas nuspręs kitaip; užrašyti SPRENDIMAI.md).
- **Baigta, kai:** nuotrauka telefone tampa teisingu įrašu po patvirtinimo; be rakto ar be kreditų – aiški klaida be programos lūžio; kito naudotojo duomenys nepasiekiami.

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
- **Baigta, kai:** nuotrauka iš Claude programėlės telefone tampa teisingu EAT įrašu.

### [ ] 2.3 Etiketė, įklijavimas ir ChatGPT (R4)
- **Baigta, kai:** etiketės vertės patvirtinamos prieš išsaugant, netinkamas įklijuotas tekstas duoda aiškią klaidą, o ChatGPT įrašymas išbandytas ir rezultatas užrašytas.

## 3 etapas. Tikslumo bandymas

### [ ] 3.1 50 pasvertų patiekalų testas
- Palyginami tikri ir AI įvertinti gramai bei kcal, prieš pataisymą ir po vieno pataisymo.
- **Baigta, kai:** vidutinė absoliuti paklaida ne didesnė kaip 20 % ir 10 %. Jei didesnė, pirma taisomas registravimas.

4–7 etapų užduotys bus suskaidytos po 3 etapo.
