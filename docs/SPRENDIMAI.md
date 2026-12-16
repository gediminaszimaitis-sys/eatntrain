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
