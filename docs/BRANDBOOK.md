# EATnTRAIN dizaino knyga (stilius B „Sportiška ir tiksli“)

Tikrasis šaltinis – `src/theme/tokens.ts`. Peržiūra gyvai: `/dizainas` (arba Profilis → „Dizaino peržiūra“). Kontrastas tikrinamas testu `tokens-contrast`.

## Spalvos

| Vaidmuo | Šviesi | Tamsi |
|---|---|---|
| `primary` (tekstas/linijos ant fono, žiedo linija) | #111312 | #C8F031 |
| `onPrimary` | #FFFFFF | #111312 |
| `accent` (pagrindinio mygtuko fonas) | #C8F031 | #C8F031 |
| `onAccent` | #111312 | #111312 |
| `accentSoft` (pasirinkimo fonas) | #ECF8C8 | #1E2610 |
| `bg` / `surface` | #F2F3F0 / #FFFFFF | #0B0C0B / #161816 |
| `text` / `textMuted` | #0E100F / #555B57 | #F2F4F0 / #9BA19C |
| `line` (tik skirtukas) / `lineStrong` (rėmeliai) | #DADDD7 / **#7F8580** | #2A2D2A / #6B716C |
| `ink` / `onInk` (lentelės antraštė, pranešimas) | #111312 / #F2F4F0 | tos pačios |

Makroelementai (užpildas / tekstas): baltymai #1F5BFF / #1747CC; riebalai #E06A00 / #A44A00; angliavandeniai **#009C84** / #00725F (šviesi); tamsioje angliavandeniai #2FD3B5.
Būsenos (tekstas / fonas), tamsi tema: patikrinta #B5E65A/#1F2B0E, įvertinta #9DB8FF/#17224A, neaišku #FFC05A/#3A2A0A, klaida #FF8A80/#3A1414.

### Savo pakeitimai, kad kontrastas tiktų
- Šviesi `lineStrong`: #8B918C → #7F8580 (buvo 2,89 : 1; dabar 3,39 ant fono, 3,77 ant paviršiaus).
- Šviesi angliavandenių užpildas: #00A38A → #009C84 (buvo 2,85 : 1).
- Tamsi `accentSoft`: #1E2610 (tekstas 14,2 : 1).
- Papildomi tokenai `ink`, `onInk` ir ikona `klaida`.

### Taisyklės
- Tekstui bent 4,5 : 1; rėmeliams, juostoms ir žiedui bent 3 : 1. `line` yra tik skirtukas (~1,2 : 1): jokia svarbi informacija ja nepiešiama, rėmeliams – `lineStrong`.
- Akcentas (žalsvai geltona) šviesioje temoje niekada nėra teksto spalva; jis tik pagrindinio mygtuko fonas. Pasirinkimo fonas – `accentSoft`.
- Būsena niekada ne vien spalva: visada ikona + žodis (Patikrinta / Įvertinta / Neaišku / Klaida); makroelementas – raidė B/R/A + skaičius.
- Kalorijų žiedas: progreso linija `primary` ant `line` takelio. Viršijus tikslą žiedas pilnas, o nuo 12 val. pagal laikrodį ant jo piešiamas antras, VIENTISAS lankas spalva `over` (ilgis = viršyta dalis; kampuoti galai; jokio rastro ar brūkšnių). Abiejuose lanko galuose lieka 3 px tarpas fono (`bg`) spalvos, kad lanko pradžia ir pabaiga aiškiai matytųsi net tamsioje temoje (laimas prieš #FF8A80). Nuo +100 % VISAS žiedas tampa vientisai `over` spalvos (be antro rato ir be tarpų); kiek viršyta, sako tekstas viduje. Po skaičiumi eilutė žodžiais: „+135 kcal · +7 %“ VISADA su ikona (nuo <1 % – „+<1 %“; netelpant – pirma mažesnis šriftas iki 12 px, tada „+7 %“, bet ikona lieka); ekrano skaitytuvui: „2 135 iš 2 000 kcal, viršyta 135 kcal, 7 procentai“. Lygiai tiek, kiek tikslas, – dar ne viršijimas.
- `over` (šviesi #C21F1F, tamsi #FF8A80) – TIK „daugiau nei tikslas“ (žiedo lankas ir tekstas „+…“, visada su ikona ir žodžiais). Kontrastas, kuris tikrai galioja: kaip tekstas ≥ 4,5 : 1 ant `bg` / `surface` (šviesi 5,4 / 6,0; tamsi 8,6 / 7,8); kaip lankas ≥ 3 : 1 ant `bg`, `surface` ir `line` takelio (šviesi 4,4 ant takelio; tamsi 6,1). Ant pilno `primary` žiedo 3 : 1 pasiekia tik šviesi tema (3,1); tamsioje tik 1,7 : 1, nes ryškiai žalio žiedo ir skaitomo (≥ 4,5 : 1) raudono 3 : 1 pasiekti neįmanoma. Todėl lanką nuo `primary` žiedo skiria NE spalvų pora, o 3 px fono tarpas abiejuose galuose + ikona + žodžiai (būsena niekada ne vien spalva). Testas tikrina tik tai, kas galioja (tekstas, lankas ant fono ir takelio), o ne `over` prieš `primary`.
- Tekstas niekada neišeina už savo ribų: jei netelpa – pirma mažesnis šriftas iki ribos (skaičius ≥ 24 px, eilutė ≥ 12 px), tada trumpesnis tekstas („+135 kcal · +7 %“ → „+7 %“). Žiedo viduje tekstas telpa į vidinį apskritimą (skersmuo = dydis − 2 × 12 px) ir užima ne daugiau kaip ~75 % jo pločio, kiekviena eilutė – vienoje eilutėje.

## Programos ikona
Pagrindinis piešinys `assets/brand/icon.svg` (viewBox 112×112, kampai rx 26, fonas #111312): E – #C8F031, T – #FFFFFF, linijos storis 9, kvadratiniai galai; raidės atskirtos 5 vnt. tarpu, regimos dalies (su kvadratiniais galais) centras 56 / 56. Visos versijos piešia TĄ PATĮ piešinį, skiriasi tik mastelis. Be apvalintų kampų: `assets/brand/icon-square.svg`. Visi failai generuojami `node scripts/make-icons.mjs` (žr. SPRENDIMAI). Taisyklės: iPhone ikona (apple-touch-icon 180) ir Expo `icon` – kvadratinės, nepermatomos, fonas #111312 (kampus apvalina sistema); maskable ikonos – pilnas fonas, raidės centruotos ir telpa į vidurinį 80 % apskritimą (spindulys ≤ 0,4 dydžio); Android adaptive – raidės telpa į 66/108 apskritimą (mastelis 0,8), fonas #111312.

## Šriftai (`assets/fonts`, SIL Open Font License)
Space Grotesk 700 – antraštės; Inter 400/500/600/700 – tekstas ir smulkūs skaičiai (`tabular-nums`); JetBrains Mono 700 – dideli skaičiai, tik nuo 15 px. Mažiausias tekstas 12 px. Visi failai turi ąčęėįšųūž, ĄČĘĖĮŠŲŪŽ, „ “ – − (testas `font-glyphs`). Nepavykus įkelti per ~4 s naudojamas sisteminis šriftas.

## Formos
Kampai: kortelė 12, mygtukas 8, žymė 6, lapo viršus 16. Tarpai 4/8/12/16/24/32 ir `HAIR` = 2 (TIK tankiems teksto blokams, pvz. pavadinimas virš smulkių duomenų). Paspaudžiami elementai bent 44 px (pagrindinis mygtukas 54). Ikonos – linijinės, 1,75 storio, kampuoti galai (`square`/`miter`; savininko pasirinkimas 2026-12-29, apvalių variantas pašalintas).

## Ikonos
diena→calendar-days, irasyti→plus, nuotrauka→camera, kodas→scan-barcode, paieska→search, produktai→apple, receptas→chef-hat, pokytis→trending-up, profilis→user, vanduo→droplet, svoris→scale, treniruote→dumbbell, kalorijos→flame, patikrinta→circle-check, ivertinta→circle-dashed, neaisku→circle-help, klaida→circle-alert, atsisiusti→download, atsijungti→log-out, nuoroda→link, nuotraukos→images, atnaujinti→refresh-cw, knyga→book-open, naujasZmogus→user-plus, zibintuvelis→flashlight, isore→external-link, varnele→check, minusas→minus, biblioteka→library, pasaulis→globe, pasiulymas→sparkles, pavyzdys→flask-conical, ispejimas→triangle-alert, aukstyn→chevron-up, zemyn→chevron-down, pazymeta→square-check, nepazymeta→square, virsyta→circle-arrow-up, laikas→clock, kopijuoti→copy, uzdaryti→x, atgal→chevron-left, pirmyn→chevron-right, istrinti→trash-2, taisyti→pencil. Naudoti tik per `Icon`; importas po vieną failą.

## Komponentai
Vienas komponentas kiekvienam darbui, kelias `src/components/*.tsx` (seni komponentai pakeisti vietoje, dublikatų nėra): Button (pagrindinis – didžiosios raidės per stilių; ilgas užrašas laužiasi), IconButton (privalomas `label`; `outlined`, `plain`, `filled`), Tag, SegmentedControl (pasirinktas: accentSoft + storas rėmelis + paryškintas; `semantics` tab arba radio), Chip/ChipRow, Checkbox, Collapsible, TextField (klaida: ikona + tekstas), Card, Screen, ScreenState (tuščia/kraunasi/klaida: ikona + tekstas), BackButton, ProgressBar (plona juosta), Toast su „Atšaukti“ (elgsena kaip senojo Snackbar: 8 s, tie patys vaidmenys), Notice (pranešimas su ženklu, žr. žemiau). Be senų dublikatų `src/components/ui` turi tik: BottomSheet, MacroChip, MacroBar, NutritionTable, ProgressRing.

### Žymos
Būsenų žymos – lygiai keturios (Patikrinta, Įvertinta, Neaišku, Klaida), kiekviena su savo ikona ir būsenos spalvomis. NEUTRALI žyma (`<Tag label icon />`) – rūšiai, ne būsenai („Mano“, „Receptas“, „Šaltinis“, „Planas“): ikona + žodis `text` spalva, `lineStrong` rėmelis, kvadratiniai kampai, BE fono spalvos. Neutralios žymos niekada nenaudoti būsenai.

### Tekstas
Visas tekstas eina per `Text` (`src/components/text.tsx`): antraštės Space Grotesk, tekstas Inter, smulkūs skaičiai Inter su tabular-nums, JetBrains Mono tik dideliems skaičiams (nuo 15 px). Variantai tik iš tipografijos skalės (h1, h2, body, bodyStrong, small, smallStrong, micro, tab, tabStrong, label, number, numberStrong, numberLarge, big); senų vardų (title, strong, caption, captionStrong) ir spalvų tonų (danger, warning) nebėra: tonai `text`, `textMuted`, `primary`, `onPrimary`, `onAccent`, `onInk`, `error`, `unclear`, `over`. Spalva visada iš tokenų. Sąrašuose ir kortelėse pavadinimas – daugiausia 2 eilutės su daugtaškiu (`lines={2}`); produkto kortelėje ir AI rezultate – pilnas tekstas; prieinamumo vardas visada pilnas.

### Viršijimo spalva (over)
`over` tekstas ≥ 4,5 : 1 su fonu, `over` lankas ≥ 3 : 1 su fonu ir takeliu. Nuo pagrindinio (primary) žiedo viršijimą skiria tarpas (fono spalvos tarpas abiejuose lanko galuose) + ikona + žodžiai („↑ +135 kcal · +7 %“), o ne spalvų pora (tamsioje temoje over/primary tik 1,74 : 1). Viršijimas niekada be ikonos.

### Pranešimai su ženklu (Notice)
Žinutė (klaida, įspėjimas, pavyko) rodoma per `Notice` (`src/components/notice.tsx`): VIENA ikona prieš tekstą (`error` → klaida, `unclear` → įspėjimas, `ok` → patikrinta; be tono – įspėjimas) ir žodžiai. Į tekstą NIEKADA nerašomi ženklai „✓ “, „⚠ “, „→ “ (ikona + simbolis būtų du ženklai ir blogai skaitytųsi balsu); `lt.ts` eilutės jais neprasideda (testas). Pranešimas su `role="alert"` skaitomas kaip vienas žodžių blokas. Toast taip pat rodo tik ikoną. Žodyje „A → B“ viduryje (pvz. „Įrašyta: obuolys, 180 g → pietūs“) rodyklė lieka kaip prasmės dalis, ne kaip ženklas.

### Būsenos be duomenų
`ScreenState`: tuščia (paieškos ikona), kraunasi (sukutis) ir klaida; problemos būsena (nėra ryšio, nėra leidimo, nepavyko) rodoma su klaidos ikona ir klaidos spalva (`icon="klaida"`).

### Seno sluoksnio nebėra
`src/theme/colors.ts`, `use-theme.ts` ir senos spalvų vardai (background, border, danger, warning, primarySoft, track) ištrinti UI.1 PR 2b; spalvas visur duoda `useTokens()`, tarpus `SPACE`/`HAIR`, kampus `RADII`; testas `design-rules.test.ts` tai tikrina visiems `src/` ir `app/` failams.

### Tikrinimas e2e
Su duomenimis (ilgas ~60 simbolių pavadinimas, 1 234 g, 12 345 kcal, „Neaišku“, klaidos, kameros leidimo nėra) 360 px abiem temomis: `noTextOverflow` (tekstas nevirsta už savo langelio) ir `textContrastProblems` (tekstas bent 3 : 1 su tikruoju fonu; tamsioje temoje juodas tekstas ant tamsaus fono pagaunamas). Žinomų išimčių sąrašas `KNOWN_ISSUES` (e2e/helpers.ts) – tuščias, ir testas tai tikrina.
