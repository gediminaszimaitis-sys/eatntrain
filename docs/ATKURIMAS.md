# Atsarginė kopija ir atkūrimas

## Kas daroma pati
Kas pirmadienį (apie 06:17–07:17 Lietuvos laiku) GitHub Actions darbas **„Atsarginė kopija“** nuskaito tavo duomenis iš Supabase, **užšifruoja** juos tavo slaptafraze ir palieka failą GitHub „Artifacts“ **90 dienų**. Failas nėra git saugykloje. Darbas tik skaito iš bazės, nieko jai nekeičia. Jei nepavyksta, darbas tampa raudonas ir GitHub atsiunčia laišką.

Į kopiją patenka visos `public` lentelės ir prisijungimo duomenys (`auth.users`, `auth.identities`), kad atkūrus įrašai liktų prie to paties naudotojo ir slaptažodis veiktų taip pat.

## Vienkartinė parengtis (prieš pirmus tikrus įrašus)
1. GitHub → repozitorija → **Settings → Secrets and variables → Actions → New repository secret**.
2. **Name:** `BACKUP_PASSPHRASE`. **Secret:** ilga slaptafrazė (bent 20 simbolių, pvz. keli atsitiktiniai žodžiai). **Išsaugok ją slaptažodžių tvarkyklėje** – be jos kopijos neatkursi.
3. Paleisk pirmą kopiją: **Actions → Atsarginė kopija → Run workflow**. Turi tapti žalias.
4. Patikrink, kiek laiko GitHub laiko failus: **Settings → Actions → General → Artifact and log retention**. Jei ten mažiau nei 90 dienų, kopijos bus laikomos tiek.

## Kaip atsisiųsti
1. **Actions → Atsarginė kopija →** pasirink žaliai pasibaigusį paleidimą.
2. Apačioje **Artifacts** paspausk `eatntrain-backup-…`. Atsisiųsi `.zip`; jame yra failas `eatntrain-…tar.gpg`.
3. Pasidėk į savo kompiuterį ar „iCloud“. Failas užšifruotas, bet laikyk jį tvarkingoje vietoje. Rekomenduoju atsisiųsti kas kelias savaites, nes GitHub failus po 90 dienų ištrina.

## Kaip atkurti (naujame, tuščiame Supabase projekte)
Atkūrimas **niekada** nedaromas į projektą, kuriame jau yra duomenų: skriptas tokį atmeta. Reikia kompiuterio su terminalu; jei to nedarysi pats, pakviesk mane ir eisime žingsnis po žingsnio.
1. Sukurk naują Supabase projektą. **Nekurk jame naudotojo** ir neįjunk nieko kito.
2. Pritaikyk migracijas: GitHub darbo srautu „Migracijos į tikrą bazę“ (jam reikia `SUPABASE_DB_URL` naujo projekto Session pooler adreso). Migracijos įkelia ir bendrus USDA produktus; atkūrimas juos pakeičia tais pačiais produktais iš kopijos (su senais id, nes dienoraščio įrašai į juos remiasi). Tik šios dvi lentelės (`reference_foods`, `off_foods`) gali būti netuščios prieš atkūrimą.
3. Savo kompiuteryje reikia: `gpg` (macOS: `brew install gnupg`) ir PostgreSQL klientas, **tokios pat versijos kaip Supabase bazė** (dabar 17: `brew install postgresql@17`).
4. Iš saugyklos paleisk (naują Session pooler adresą įrašyk vietoj `ADRESAS`, jo niekam nerodyk):
   ```bash
   CONFIRM_RESTORE=yes BACKUP_PASSPHRASE='tavo slaptafrazė' scripts/restore-backup.sh eatntrain-…tar.gpg 'ADRESAS'
   ```
5. Pabaigoje turi pasirodyti „Restore finished.“ Skriptas palygina kiekvienos lentelės eilučių skaičių su kopijos sąrašu, o tada dar kartą paleidžia pasikartojančias duomenų migracijas (`supabase/migrations/*_reference_data_*.sql`): senesnėje kopijoje trūkstami bendri produktai (USDA) grįžta, esami lieka su kopijos id. Senų įrašų vertės nepersiskaičiuoja: atkūrimas jas grąžina tokias, kokios buvo.
6. Prisijunk programoje tuo pačiu el. paštu ir slaptažodžiu kaip anksčiau. Pakeisk Cloudflare kintamuosius (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY`) į naujo projekto ir perstatyk svetainę.

## Kaip tikrinama, kad kopija veikia
Kiekvieno PR metu GitHub Actions (darbas `database`): sukuria kopiją iš išgalvotų duomenų su tais pačiais skriptais, ištuština bazę, atkuria ir tikrina, kad **kiekvienos lentelės kiekvienos eilutės visos vertės sutampa** (ne tik eilučių skaičius; kiekvienoje lentelėje yra bent viena eilutė, taip pat ištrintas įrašas ir įrašas be gramų), kad atkūrimas nepersiskaičiavo „seno“ įrašo, kad dienų sumos sutampa, kiekvienas naudotojas prisijungia senu slaptažodžiu ir mato tik savo įrašus. Be to patikrinta, kad sugadintas failas ir neteisinga slaptafrazė neatkuriami, o atkūrimas į ne tuščią bazę atmetamas.

## Ko tai nepadengia
- Kopija daroma kartą per savaitę: tarp dviejų kopijų įvesti įrašai gali dingti, jei bazė sugestų. Dažnesnę kopiją galima paleisti ranka.
- Nuotraukų nelaikome (jos lieka pokalbyje).
- Mokamas Supabase planas (nuo ~25 USD/mėn.) daro dienos kopijas pats. Jei duomenys taps svarbesni, verta apsvarstyti.
