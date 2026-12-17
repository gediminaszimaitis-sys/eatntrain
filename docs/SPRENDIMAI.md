# Sprendimai

| Data | Sprendimas | Priežastis |
| --- | --- | --- |
| 2026-12-16 | Pradžioje tik naršyklės versija | Savininko pasirinkimas |
| 2026-12-16 | Pagrindinis AI būdas – Claude jungtis (MCP), ChatGPT papildomas | Naudojama turima prenumerata, nereikia API rakto |
| 2026-12-16 | Maistinės vertės iš duomenų bazės, ne iš AI | Patikrinama ir pataisoma |
| 2026-12-16 | Expo SDK 58 (ne 59), TypeScript ~6.0.3 (ne 7.0), React 19.3.0 / React Native 0.88.2 | Versijos iš oficialaus SDK 58 šablono; SDK 59 dar ne „latest“ |
| 2026-12-16 | Apatinėje juostoje „Produktai“ (ne „Produktas“); vieno produkto ekranas – 0.2 | Taip parašyta UZDUOTYS 0.1 |
| 2026-12-16 | `npm run db:types` kol kas tik išveda pranešimą | Supabase prijungiamas 0.3 |
| 2026-12-16 | Ekranai `app/` šaknyje, `web.output = single` (viena SPA) | Dera su CLAUDE.md struktūra; paprasta talpinti statiškai |
| 2026-12-16 | Lint: `expo lint` (ESLint 9 + eslint-config-expo); vienetų testai: jest-expo + Testing Library; e2e: Playwright su `serve` | Oficialūs Expo įrankiai, veikia ir telefonuose |
| 2026-12-16 | Apatinės juostos užrašų šriftas 10 px | Esant 360 px, „Tendencijos“ netilpo didesniu šriftu; e2e testas tikrina, kad užrašai nenukirpti |
| 2026-12-16 | Ekranvaizdžiai laikomi `docs/ekranvaizdziai/` | Savininkui peržiūrėti; jie sugeneruoti e2e testo su išgalvotu (tuščiu) turiniu |
| 2026-12-16 | Apatinė juosta: Diena, Įrašyti, Produktai, Pokytis, Profilis; Profilis pakeičia Nustatymus | Savininko sprendimas (0.2) |
| 2026-12-16 | Vieno produkto ekranas – `/produktas/[id]` šakninėje `Stack`, ne skirtuke; „Atgal“ be istorijos veda į Produktus | Be apatinės juostos; tiesiogiai atidarius nėra ką grąžinti |
| 2026-12-16 | Eskizų būsenų jungikliai `?busena=` ir `?scenarijus=` veikia tik su `EXPO_PUBLIC_ESKIZAI=1` (`npm run web` jį įjungia; `npm run build:web` ne) | Paskelbtoje versijoje jų nėra; tikrina vienetų ir e2e testai (atskira „paskelbta“ versija :8082) |
| 2026-12-16 | `public/index.html` (lang="lt", viewport-fit=cover), nes `web.output` yra `single` | Expo naudoja šį šabloną; tikrinamas surinktas `dist/index.html` |
| 2026-12-16 | Išgalvoti duomenys – `src/mock/`; bendri komponentai be mitybos logikos – `src/components/`; mitybos ekranų dalys – `src/features/eat/` | TRAIN kuriamas atskirai; bendrus komponentus bus lengva sujungti |
| 2026-12-16 | Skaičiai per `src/i18n/format.ts` (kablelis, tarpas tūkstančiams, tikras minuso ženklas); tekstuose venkiame skaitvardžių su daiktavardžiais („Įrašų su duomenimis: 4 iš 5“) | Lietuviški linksniai; nereikia daugiskaitos taisyklių |
| 2026-12-16 | `typedRoutes` išjungtas | Sugeneruoti tipai skiriasi vietoje ir CI; maršrutai tikrinami e2e testais |
| 2026-12-16 | Grafikai – paprasti `View` elementai, be bibliotekos; kiekvienas turi tekstinę santrauką | Savininko sprendimas; prieinamumas |
| 2026-12-16 | Minimalus šriftas 12 px, apatinė juosta 64 px + apatinis saugus tarpas | Savininko reikalavimas; e2e tikrina šriftą, 44 px valdiklius ir apkarpytus užrašus |
| 2026-12-16 | Paieška be lietuviškų raidžių (`src/domain/search.ts`) jau eskize | Maža, bet padaro eskizą tikresnį; pilna paieška – 1.2 |
| 2026-12-16 | Apatinė juosta 72 px + apatinis saugus tarpas; užrašas `lineHeight 18`, `flexShrink 0` (anksčiau 64 px, `y`/`į` apačios buvo nukirptos) | e2e dabar tikrina `scrollHeight ≤ clientHeight`, tėvinių elementų `overflow` ir eilutės aukštį |
| 2026-12-16 | Eskizo duomenys – bendra atminties saugykla `src/mock/store.ts` (iki puslapio perkrovimo), be duomenų bazės; vienas bendras patvirtinimo pranešimas šakniniame `app/_layout.tsx` | Įrašas iš „Įrašyti“ iškart matomas „Diena“, „Atšaukti“ jį pašalina |
| 2026-12-16 | Rodoma diena perduodama adresu `?diena=YYYY-MM-DD` (šiandien – be parametro); netinkama ar būsima data → šiandien | Praeities dienos įrašomos, taisomos ir kopijuojamos kaip šiandien; „Kopijuoti“ ima dieną prieš rodomą |
| 2026-12-16 | Įrašo taisymas – tas pats produkto ekranas su parametru `irasas`; mygtukai „Išsaugoti“ ir „Ištrinti“ (ištrynus – „Atšaukti“) | Savininko prašymas; verčių kopija nekeičiama produkto pataisymu |
| 2026-12-16 | „Šiandien“ rodomas tik žiūrint kitą dieną; juosta „Įrašoma į: …“ tik ne šiandienos dienai | Mažiau triukšmo pagrindiniame vaizde |
| 2026-12-16 | „Įrašyti“: paieška viršuje, valgis viena eilute („Valgis: Pietūs“), režimai `SegmentedControl` vienoje eilutėje; antraštė `Įrašyti` paslėpta vizualiai (lieka ekrano skaitytuvui) | Telpa ≥4 produktai be slinkimo 360×740 |
| 2026-12-16 | Datos „d.“ susiejamas su dienos skaičiumi nepertraukiamu tarpu | Neliktų vieno „d.“ eilutėje |
| 2026-12-16 | Paspaudus „Įrašyti“ apatinėje juostoje, `valgis` ir `diena` išvalomi (perimamas `tabPress`, nes standartinis perėjimas grąžina senus parametrus) ir pradedama nuo šiandienos bei valgio pagal laiką; ranka pasirinktas valgis taip pat pamirštamas | Kitą dieną ar valgį naudojame tik atėjus per „+“; grįžus „Atgal“ iš produkto jie išlieka (parametrai lieka adrese) |
| 2026-12-16 | Juostoje „Įrašoma į: …“ yra „Keisti į šiandien“ (Įrašyti ir naujo įrašo produkto ekrane; taisant esamą įrašą – ne) | Savininko prašymas; valgis nekeičiamas |
| 2026-12-16 | „Šiandien“ perskaitomas iš naujo, kai programa vėl parodoma (`AppState`), ir paleidžiant | Atidaryta per vidurnaktį programa nebeliks su vakarykšte „šiandien“; tikrina vienetų ir e2e testai su pakeistu laiku |
| 2026-12-17 | Vienas tikras Supabase projektas (nemokamas limitas – 2; antras skirtas TRAIN). Bandymų projekto nėra: migracijos, RLS ir `seed.sql` tikrinamos laikinoje vietinėje Supabase GitHub Actions (`check.yml`, darbas `database`) | Savininko sprendimas (0.3); jokių raktų `check.yml` darbe |
| 2026-12-17 | Supabase CLI prisegtas prie 2.122.1 (naudoja `config.toml`; 3.x naudoja kitą formatą) | Nuspėjamumas; atnaujinsime sąmoningai |
| 2026-12-17 | Migracijos į tikrą bazę – tik `.github/workflows/db-migrate.yml`: rankinis (`workflow_dispatch`), tik iš `main`, visada pirma bandomasis paleidimas (`--dry-run`) ir kontrolinis kodas; taikoma tik įvedus `TAIKYTI` ir kodą. Niekada automatiškai, `seed.sql` į tikrą bazę nekeliamas | Savininko sprendimas; GitHub „Required reviewers“ jo plane privačiame repozitorijuje neveikia |
| 2026-12-17 | Be `SUPABASE_ACCESS_TOKEN`. `supabase db push --db-url` su vieno projekto **Session pooler** adresu, saugomu GitHub paslaptyje `SUPABASE_DB_URL` | Dokumentacija: bendras pooleris – IPv4, GitHub vykdyklės gali neturėti IPv6; slaptažodis adrese turi būti užkoduotas procentais. Jei 2.1 reikės rakto – tik šio projekto |
| 2026-12-17 | Talpinimas: Cloudflare Workers Static Assets su GitHub integracija (`wrangler.jsonc`, `not_found_handling: single-page-application`, `workers_dev` įjungtas) | Savininko sprendimas; nuorodos kaip `/produktai` veikia po atnaujinimo |
| 2026-12-17 | Peržiūrų (preview) nėra: `preview_urls: false`, Cloudflare nustatymuose šakų (ne `main`) kūrimas išjungiamas. Jei vis tiek susikurtų – `scripts/build-web.mjs` ne `main` šakoje renka tik eskizus su juosta „BANDYMŲ APLINKA“, be adreso ir rakto, ir tikrina, kad rezultate jų nėra | Savininko sąlyga: peržiūrose negali būti tikros bazės |
| 2026-12-17 | Programos režimai (`src/config/app-mode.ts`): `sketch` (EXPO_PUBLIC_ESKIZAI=1), `live` (reikia `EXPO_PUBLIC_SUPABASE_URL` ir `EXPO_PUBLIC_SUPABASE_KEY` – tik publishable/anon raktas), `misconfigured` – aiški klaidos ekrano žinutė; slaptas raktas atmetamas. Niekada tyliai nerodomi išgalvoti duomenys | Savininko sąlyga; atskiro „testinė/tikra“ ženklo nereikia – bazė viena |
| 2026-12-17 | Pavyzdiniai duomenys: juosta „Pavyzdiniai duomenys, ne tavo įrašai“ visuose ekranuose, kol duomenys dar išgalvoti (iki 1.x); eskizų versijoje papildomai juosta „BANDYMŲ APLINKA“ | Kad išgalvoti skaičiai nebūtų palaikyti tikrais |
| 2026-12-17 | Registracija išjungta (`enable_signup=false`); naudotojas kuriamas Supabase skydelyje. Slaptažodis ≥10 simbolių | Vienas naudotojas |
| 2026-12-17 | `supabase/tests/rls.sql` (psql, transakcija atšaukiama) ir `api.test.mjs` (per API); `scripts/test-db-plain.sh` – tas pats RLS testas ant paprasto Postgres be Docker | Sandėlyje Docker nėra; pilnas patikrinimas vyksta GitHub Actions |
| 2026-12-17 | Paskelbtos programos adresas: `https://eatntrain.ntx-crm.workers.dev` (`ntx-crm` – savininko Cloudflare paskyros `workers.dev` subdomenas, bendras kitiems jo projektams; jo nekeičiame) | Cloudflare `workers.dev` subdomenas priklauso paskyrai; savo domeną galima prijungti vėliau |
| 2026-12-17 | Naudotojas kuriamas Supabase skydelyje (Authentication → Users → Add user → Create new user, Auto Confirm); registracija išjungta | Vienas naudotojas; `seed.sql` į tikrą bazę nekeliamas |
| 2026-12-17 | Pirma migracija (`20261217090000_profiles_and_targets.sql`) tikrai bazei pritaikyta savininko ranka (`TAIKYTI` + kodas) po dry-run; dry-run išvestis imama iš stdout ir stderr (CLI sąrašą rašo į stderr) | Savininko sprendimas: migracijas taiko tik jis |
