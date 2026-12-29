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
- Kalorijų žiedas: progreso linija `primary` ant `line` takelio.

## Šriftai (`assets/fonts`, SIL Open Font License)
Space Grotesk 700 – antraštės; Inter 400/500/600/700 – tekstas ir smulkūs skaičiai (`tabular-nums`); JetBrains Mono 700 – dideli skaičiai, tik nuo 15 px. Mažiausias tekstas 12 px. Visi failai turi ąčęėįšųūž, ĄČĘĖĮŠŲŪŽ, „ “ – − (testas `font-glyphs`). Nepavykus įkelti per ~4 s naudojamas sisteminis šriftas.

## Formos
Kampai: kortelė 12, mygtukas 8, žymė 6, lapo viršus 16. Tarpai 4/8/12/16/24/32. Paspaudžiami elementai bent 44 px (pagrindinis mygtukas 54). Ikonos – linijinės, 1,75 storio, kampuoti galai.

## Ikonos
diena→calendar-days, irasyti→plus, nuotrauka→camera, kodas→scan-barcode, paieska→search, produktai→apple, receptas→chef-hat, pokytis→trending-up, profilis→user, vanduo→droplet, svoris→scale, treniruote→dumbbell, kalorijos→flame, patikrinta→circle-check, ivertinta→circle-dashed, neaisku→circle-help, klaida→circle-alert, laikas→clock, kopijuoti→copy, uzdaryti→x, atgal→chevron-left, pirmyn→chevron-right, istrinti→trash-2, taisyti→pencil. Naudoti tik per `Icon`; importas po vieną failą.

## Komponentai (`src/components/ui`)
Button (pagrindinis – didžiosios raidės per stilių), IconButton (privalomas `label`), Tag, MacroChip, Segmented (pasirinktas: accentSoft + storas rėmelis + paryškintas), TextField, Card, BottomSheet, Toast su „Atšaukti“, ProgressRing, MacroBar, NutritionTable.
