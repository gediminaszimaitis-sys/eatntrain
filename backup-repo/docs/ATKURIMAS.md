# Atsarginė kopija ir atkūrimas

## Kas daroma pati
Kas pirmadienį (apie 06:17–07:17 Lietuvos laiku) darbas **„Atsarginė kopija“** nuskaito duomenis iš Supabase, **užšifruoja** juos tavo slaptafraze ir palieka failą šios (privačios) saugyklos „Artifacts“ **90 dienų**. Failas nėra git saugykloje. Darbas tik skaito iš bazės. Jei nepavyksta, tampa raudonas ir GitHub atsiunčia laišką. Be to, kopija daroma prieš kiekvieną automatinę migraciją (jos paprašo pagrindinės saugyklos darbas).

Į kopiją patenka visos `public` lentelės ir prisijungimo duomenys (`auth.users`, `auth.identities`), kad atkūrus įrašai liktų prie to paties naudotojo, o slaptažodis veiktų taip pat.

## Kaip atsisiųsti
1. Šioje saugykloje: **Actions → Atsarginė kopija →** pasirink žaliai pasibaigusį paleidimą.
2. Apačioje **Artifacts** paspausk `eatntrain-backup-…`. Atsisiųsi `.zip`; jame yra failas `eatntrain-…tar.gpg`.
3. Pasidėk į savo kompiuterį ar „iCloud“. GitHub failus po 90 dienų ištrina, todėl rekomenduoju atsisiųsti kas kelias savaites.

## Kaip atkurti (naujame, tuščiame Supabase projekte)
Atkūrimas **niekada** nedaromas į projektą, kuriame jau yra duomenų: skriptas tokį atmeta. Reikia kompiuterio su terminalu; jei to nedarysi pats, pakviesk Claude ir eisime žingsnis po žingsnio.
1. Sukurk naują Supabase projektą. **Nekurk jame naudotojo** ir neįjunk nieko kito.
2. Pritaikyk migracijas pagrindinės (viešos) saugyklos darbu „Migracijos į tikrą bazę“ (jam reikia `SUPABASE_DB_URL` naujo projekto Session pooler adreso).
3. Kompiuteryje reikia: `git`, `gpg` (macOS: `brew install gnupg`) ir PostgreSQL klientas **tokios pat versijos kaip Supabase bazė** (dabar 17: `brew install postgresql@17`).
4. Atsisiųsk programos kodą (jame yra atkūrimo skriptas ir migracijos):
   ```bash
   git clone https://github.com/gediminaszimaitis-sys/eatntrain.git
   cd eatntrain
   ```
5. Paleisk (naują Session pooler adresą įrašyk vietoj `ADRESAS`, jo niekam nerodyk):
   ```bash
   CONFIRM_RESTORE=yes BACKUP_PASSPHRASE='tavo slaptafrazė' scripts/restore-backup.sh eatntrain-…tar.gpg 'ADRESAS'
   ```
6. Pabaigoje turi pasirodyti „Restore finished.“ Skriptas palygina kiekvienos lentelės eilučių skaičių su kopijos sąrašu ir paleidžia pasikartojančias duomenų migracijas (USDA produktai).
7. Prisijunk programoje tuo pačiu el. paštu ir slaptažodžiu. Pakeisk Cloudflare kintamuosius (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY`) į naujo projekto ir perstatyk svetainę.

## Kaip tikrinama, kad kopija veikia
Darbas **„Atkūrimo testas“** (kartą per mėnesį ir kai keičiasi skriptai): sukuria kopiją iš išgalvotų duomenų su tais pačiais skriptais, ištuština bazę, atkuria ir tikrina, kad **kiekvienos lentelės kiekvienos eilutės visos vertės sutampa**, kad atkūrimas nepersiskaičiavo „seno“ įrašo, kad kiekvienas naudotojas prisijungia senu slaptažodžiu ir mato tik savo įrašus; sugadintas failas ir neteisinga slaptafrazė neatkuriami; į ne tuščią bazę neatkuriama.

## Ko tai nepadengia
- Kopija daroma kartą per savaitę (ir prieš migracijas): tarp jų įvesti įrašai gali dingti, jei bazė sugestų. Dažnesnę galima paleisti ranka.
- Nuotraukų nelaikome (jos lieka pokalbyje).
- Mokamas Supabase planas (nuo ~25 USD/mėn.) daro dienos kopijas pats.
