# EATnTRAIN

Asmeninis mitybos (EAT) ir vėliau treniruočių (TRAIN) registras bei patarėjas. Dabar kuriama tik EAT dalis ir tik naršyklės versija.

- Reikalavimai: `docs/SPEC.md` (funkcijų numeriai R1, G1, A1 ir t. t.)
- Užduotys ir jų būsena: `docs/UZDUOTYS.md`
- Sprendimai: `docs/SPRENDIMAI.md`

## Bendravimas

- Su savininku bendrauk lietuviškai ir paprastai: jis ne programuotojas.
- Ko reikia iš jo (paskyra, raktas, mygtukas), rašyk numeruotais žingsniais ir nurodyk, kur spausti.
- Klausk tik to, ko negali nuspręsti pats. Smulkius techninius sprendimus priimk ir užrašyk `docs/SPRENDIMAI.md`.
- Jei specifikacija prieštarauja sau ar užduočiai, sustok ir paklausk.

## Darbo eiga

1. Dirbk tik su viena užduotimi iš `docs/UZDUOTYS.md`. Nepradėk kitos be savininko sutikimo.
2. Pirma pateik trumpą planą ir palauk patvirtinimo.
3. Dirbk atskiroje git šakoje. Commit pranešimai anglų kalba.
4. Parašyk testus kartu su kodu ir paleisk `npm run check`.
5. Pabaigoje parašyk: kas padaryta, kaip tai išbandyti telefone, kas neveikia ar nepatikrinta.
6. Savininkui patvirtinus, sujunk šaką ir atnaujink užduoties būseną.

Nesakyk, kad kažkas veikia, jei to nepaleidai.

## Technologijos

- Expo (React Native, Expo Router) ir TypeScript `strict` režimu; dabar leidžiama kaip naršyklės programa.
- Supabase ES regione: Postgres, Auth, Edge Functions.
- Testai: skaičiavimams – vienetų testai, pagrindiniams keliams – Playwright telefono dydžio lange.
- Naudok naujausias stabilias versijas, kurios dera tarpusavyje. Prieš naudodamas biblioteką pasitikrink jos oficialią dokumentaciją.
- Nenaudok bibliotekų, kurios veikia tik naršyklėje, jei yra tinkanti ir telefonų programėlėms.

## Struktūra

```text
app/                  ekranai (Expo Router)
src/components/       bendri komponentai
src/domain/           skaičiavimai be React ir be Supabase
src/data/             užklausos į Supabase
src/i18n/lt.ts        visi sąsajos tekstai
supabase/migrations/  duomenų bazės pakeitimai
supabase/functions/   serverio funkcijos ir MCP jungtis
docs/                 specifikacija, užduotys, sprendimai
```

## Nekeičiamos taisyklės

Duomenys
- AI pateikia produktą ir gramus. Maistines vertes skaičiuoja `src/domain` arba serveris iš duomenų bazės.
- Jei produkto bazėje nėra, AI įvertis leidžiamas tik su žyma „Neaišku“.
- Nežinoma maistinė vertė yra `null`, niekada ne 0. Sumos rodo, kokia dalis duomenų žinoma.
- Dienoraščio įrašas saugo verčių kopiją. Produkto pataisymas nekeičia senų įrašų.
- Bazėje: gramai, kcal, ml, UTC laikas ir atskira vietinė diena (`local_date`). Laiko juosta – Europe/Vilnius.
- Kiekvienas produktas turi vieną vienetą (`basis`): vertės 100 g arba 100 ml. Įrašas turi tą patį vienetą ir kiekį laiko savo stulpelyje (`grams` arba `ml`). Mililitrai niekada nelaikomi gramais ir atvirkščiai; tankio nėra, 1 ml ≠ 1 g. Produkto vienetas nekeičiamas (norint kito – kuriamas naujas produktas); senų įrašų vienetas irgi nekeičiamas.
- Open Food Facts įrašai laikomi atskirai, su šaltiniu ir licencija. Jų nemaišyk su savais.

Saugumas
- Kiekvienoje lentelėje su naudotojo duomenimis įjungtas RLS. Testas tikrina, kad kitas naudotojas duomenų nemato.
- Raktų nerašyk į kodą, pokalbį ar git. `service_role` raktas nepatenka į programą.
- MCP įrankiai veikia prisijungusio naudotojo teisėmis. Juose nėra viso registro trynimo.
- Jau pritaikytos migracijos nekeisk – kurk naują. Prieš naikindamas duomenis ar stulpelius, gauk aiškų sutikimą ir padaryk kopiją.
- Įprastos migracijos tikrai bazei taikomos automatiškai: sujungus į `main`, kai `check` ir `database` žali – užšifruota kopija, dry-run, taikymas (`.github/workflows/db-auto-migrate.yml`). Pavojingos (DROP TABLE/COLUMN/SCHEMA, TRUNCATE, DELETE, tipo keitimas, RLS išjungimas ar politikos šalinimas, teisės `anon`, UPDATE naudotojo lentelėse) ir neaiškios sustoja; jas taiko savininkas rankiniu būdu (`TAIKYTI` + kodas). Neapeik šios patikros ir nekeisk jos taisyklių be savininko sutikimo.
- Kiekvieno PR su migracija aprašyme paprastais žodžiais parašyk: ką ji keičia ir ar ji pavojinga (ar sustos automatinė patikra).
- Migracija ir nuo jos priklausantis ekranas – atskiri PR. Ekrano PR jungk tik pats asmeniškai patikrinęs Actions žurnale, kad migracija pritaikyta (Apply žalias, neįtaikytų nebeliko); savininko tada klausti nereikia. Pačios migracijos PR be savininko patvirtinimo nejunk. Tikrai bazei migracijų ranka netaikyk.
- Tikrų savininko mitybos ir svorio duomenų nekelk į git. Testams naudok išgalvotus. Katalogas `private/` įtrauktas į `.gitignore`.

Sąsaja
- Kalba lietuviška; tekstai tik `src/i18n/lt.ts`.
- Pirmiausia telefonas: 360 px plotis, mygtukai bent 44 px, veikia šviesi ir tamsi tema.
- Būsenos rodomos ne vien spalva. Kiekvienas ekranas turi tuščią, krovimosi ir klaidos būseną.

Patarėjas
- Tikslus skaičiuoja formulės iš specifikacijos, ne AI. Pakeitimas įsigalioja tik naudotojui patvirtinus.
- Nesiūlyk didesnio nei 1 % kūno svorio mažinimo per savaitę.

## Komandos

Sukurk ir palaikyk jas 0.1 užduotyje:

- `npm run web` – paleisti naršyklėje
- `npm run check` – tipai, lint ir vienetų testai
- `npm run test:e2e` – pagrindinių kelių testai
- `npm run db:types` – atnaujinti duomenų bazės tipus
