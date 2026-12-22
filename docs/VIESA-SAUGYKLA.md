# Saugyklos perjungimas į viešą: patikra ir žingsniai

> **Būsena (2026-12-22): perėjimas a–f baigtas.** Saugykla vieša, seni artefaktai, paleidimai ir komentarai ištrinti, #45 sujungtas, `main` apsaugotas (PR + žali `check` ir `database`), migracija #43 pritaikyta rankiniu darbu su `KOPIJA_PAS_MANE` (17 iš 17 migracijų, neįtaikytų nėra). „Atsarginė kopija“ ir „Automatinės migracijos“ lieka išjungti, kol bus nustatytas `BACKUP_REPO`; kol kas kopija – JSON failas pačiam (`docs/KOPIJA-RANKA.md`, iki 2027-02-28). Likę: privati `eatntrain-backup` saugykla, el. pašto klausimas (4 skyrius).

Tikslas: padaryti saugyklą `eatntrain` viešą (nemokamos GitHub Actions minutės), nepaviešinant nieko apie tikrus duomenis. Šis dokumentas – patikros rezultatai ir **ką tau daryti, eilės tvarka**. Pati saugykla perjungiama tik tavo rankomis.

## 1. Santrauka

| Klausimas | Rezultatas |
| --- | --- |
| Raktai, slaptažodžiai, tikri duomenys visoje git istorijoje (visos šakos, visi PR) | **Nerasta.** Rastos tik išgalvotos reikšmės testuose (žr. 4 skyrių). |
| Darbų žurnalai (70 tikros bazės darbų paleidimų) | Slaptų reikšmių nėra (slaptažodis užmaskuotas). Matyti **Supabase projekto ID** (jis ir taip yra viešoje svetainės programoje), migracijų pavadinimai ir artefakto dydžiai. Pataisyta, kad ateityje ir projekto ID, ir adreso dalys būtų maskuojamos. |
| Seni paleidimai ir artefaktai | **Ištrinti reikia:** 13 atsarginių kopijų artefaktų, 188 paleidimų (kopijos, migracijos, funkcijų skelbimas) ir 40 Cloudflare roboto komentarų PR (juose Cloudflare paskyros ID nuoroda). Skriptas: `scripts/clean-before-public.sh` (žr. 3 skyrių). |
| Atsarginės kopijos | Pereina į **privačią** saugyklą `eatntrain-backup` (failai: `backup-repo/`). Viešoje saugykloje kopijų daryti nebegalima: darbai patys atsisako, jei saugykla vieša. Kol jos nėra – laikinai **CSV kopija pačiam** (`docs/KOPIJA-RANKA.md`) ir rankinė migracija su `KOPIJA_PAS_MANE` (iki 2027-02-28). |
| Licencija | `LICENSE`: **All rights reserved** (žr. 6 skyrių). |
| Vienas dalykas, kurį turi apsispręsti | **Tavo el. paštas yra 44 sujungimų (commit) autoriaus lauke** (žr. 4 skyrių, „El. paštas“). |

## 2. Eilės tvarka (laikinas kelias, kol GitHub minutės neatsinaujino)

Kol privačios saugyklos Actions minutės išnaudotos, pagrindinės saugyklos patikros (`check`) neveikia, todėl PR jungiamas jau **po** perjungimo į viešą. Atsarginės kopijos privačioje saugykloje kol kas nebus; vietoje to **kopiją pasidarai pats** (CSV iš Supabase skydelio, `docs/KOPIJA-RANKA.md`). Kad tarpuvaldyje niekas nenueitų į viešus artefaktus, seni „kopijų“ darbai laikinai išjungiami.

a) **Tu** eksportuoji CSV pagal `docs/KOPIJA-RANKA.md` ir patikrini eilučių skaičius.
b) **Claude** (arba tu) ištrina senus paleidimus, artefaktus ir roboto komentarus (3 skyrius). Pirma `scripts/clean-before-public.sh` be `--yes` – tik skaičiai; trinama tik tau pasakius.
c) **Tu** išjungi du darbus (**Actions → Atsarginė kopija → ⋯ → Disable workflow**; tas pats su **Automatinės migracijos į tikrą bazę**) ir perjungi saugyklą į viešą (Settings → General → apačioje **Danger Zone → Change repository visibility → Change to public**). Iškart po to įjunk 7 skyriaus apsaugas.
d) **Claude** perleidžia #45 `check` (nemokamai); **tu** patvirtini sujungimą. **Automatinės migracijos darbo neįjunk iš naujo**, kol nenustatytas `BACKUP_REPO` (viešoje saugykloje be jo jis vis tiek sustotų): migracijas taikai rankiniu būdu (e). Darbo „Atsarginė kopija“ taip pat nejunk: viešoje saugykloje jis atsisako veikti.
e) **Tu** paleidi rankinę migraciją (**Actions → Migracijos į tikrą bazę → Run workflow**): pirma tuščius laukus (gausi dry-run ir patikros kodą), paskui `TAIKYTI`, kodas ir lauke **„Kopiją padariau pats“** – `KOPIJA_PAS_MANE`. Prieš tai dar kartą paleisk eilučių skaičių užklausą (`docs/KOPIJA-RANKA.md`, 2c). Darbas be to žodžio viešoje saugykloje **nieko netaiko**. Žodis veikia tik kol nenustatytas `BACKUP_REPO` ir tik iki 2027-02-28; žurnale ir suvestinėje parašyta „Kopiją darė savininkas“. Dry-run ir `TAIKYTI` + kodas lieka kaip buvę. (Pavojingų migracijų automatinė patikra yra tik automatiniame darbe; rankiniame tave saugo dry-run, kodas ir `TAIKYTI`.)
f) **Tu** patikrini žurnale: **Apply** žalias, ir dar kartą paleidus tuščius laukus dry-run rodo, kad taikyti nėra ko.

Vėliau, kai GitHub minutės atsinaujins ar sutvarkysi `eatntrain-backup` (`backup-repo/docs/NUSTATYMAS.md`), galima grįžti prie pilnai automatinio kelio (7–8 žingsniai žemiau, „Kai bus privati kopijų saugykla“).

### Kai bus privati kopijų saugykla
1. Atlik `backup-repo/docs/NUSTATYMAS.md` (A ir B dalys), paleisk pirmą kopiją ir atkūrimo testą.
2. Tada įjunk „Automatinės migracijos…“ (Actions → darbas → **Enable workflow**); kintamasis `BACKUP_REPO` išjungia „KOPIJA_PAS_MANE“ kelią.
3. Pasakyk Claude – jis paruoš PR, kuris pašalina senąjį `backup.yml` ir kopijos skriptus, o tu pašalink paslaptį `BACKUP_PASSPHRASE` šioje saugykloje.

## 3. Ką ištrinti prieš perjungimą

Kai saugykla tampa vieša, viešais tampa **visi** seni žurnalai, artefaktai ir komentarai. Ištrinti reikia:

| Kas | Kiek | Kodėl |
| --- | --- | --- |
| Artefaktai `eatntrain-backup-…` ir `eatntrain-backup-before-migration-…` | 13 | Užšifruotos tikros bazės kopijos; viešoje saugykloje juos atsisiųstų bet kuris prisijungęs GitHub naudotojas. **Svarbiausia.** |
| Paleidimai: „Atsarginė kopija“, „Migracijos į tikrą bazę“, „Automatinės migracijos…“, „Edge Functions į tikrą projektą“ | 4 + 7 + 94 + 83 = 188 | Žurnaluose – projekto ID, migracijų sąrašas, artefaktų dydžiai. |
| Cloudflare roboto komentarai PR (`cloudflare-workers-and-pages[bot]`) | 40 | Kiekviename – nuoroda į Cloudflare skydelį su paskyros ID. |

Palikti galima: `check` paleidimus ir `e2e-screenshots` (tik išgalvoti duomenys).

**Kaip (skriptas, jei turi `gh`):** kompiuteryje, saugyklos kataloge, po `gh auth login`:

```bash
scripts/clean-before-public.sh gediminaszimaitis-sys/eatntrain
```

Jis tik parodo skaičius. Ištrinti: pridėk `--yes`. Po to paleisk be `--yes` – visi trys skaičiai turi būti 0. (Skriptas ištrina tik išvardytus dalykus.)

**Be skripto (svetainėje):** Actions → pasirink darbą kairėje → atidaryk paleidimą → **⋯ → Delete workflow run** (188 kartus – nepatogu, todėl rekomenduoju skriptą; Claude to padaryti negali: jo prieiga neturi teisės trinti). Artefaktai: atidaryk paleidimą → apačioje „Artifacts“ → šiukšliadėžė. Komentarai: kiekvieno PR → komentaras → **⋯ → Delete**.

## 4. Kas patikrinta ir ką radau

### Git istorija (142 sujungimai, visos 89 šakos, visi 44 PR)
Tikrinta: raktų šablonai (JWT, `sb_secret_…`, `sb_publishable_…`, `sk-ant-…`, `ghp_…`, AWS, privatūs raktai), duomenų bazės adresai su slaptažodžiu, Supabase projekto adresai, ilgos atsitiktinės eilutės, slaptažodžių priskyrimai, visų kada nors buvusių failų pavadinimai (`private/`, `.env*`, `*.gpg`, `*.dump`, CSV, XLSX ir pan.), el. paštai, tavo vardas, PR aprašymai ir komentarai.

- **Raktų ir slaptažodžių: nėra.** Rasti dalykai – tik išgalvoti: `sb_publishable_e2e_made_up_key_…`, pavyzdinis „slaptas raktas“ iš abėcėlės raidžių (testas, kad tokį raktą programa atmestų), `Sup3rSecretPass`, `hunter2hunter2` (testai, kad slėpimas veikia), testiniai naudotojai `…@example.invalid` su slaptažodžiais `Testas-A-12345` (tik vietinė Supabase).
- **`private/`, `.env`, kopijų ir iškrovų failų istorijoje niekada nebuvo.** Failas `.env.example` – tuščias šablonas.
- **Duomenų failai:** `data/usda/*.csv` – viešas USDA duomenų rinkinys; `docs/review/*.xlsx` – produktų/porcijų peržiūros lentelės (su tavo sprendimų stulpeliu apie USDA produktus; autorius `openpyxl`). Jei nenori, kad tavo sprendimai matytųsi, pasakyk.
- **Ekranvaizdžiai** `docs/ekranvaizdziai` ir e2e – iš išgalvotų duomenų.
- **Svetainės adresas** `eatntrain.ntx-crm.workers.dev` yra kode ir dokumentuose (turi būti: serveris tikrina leidžiamus adresus). `ntx-crm` – tavo Cloudflare paskyros `workers.dev` pavadinimas, bendras kitiems tavo projektams. Jis ir taip matomas visiems, kas atidaro svetainę; tiesiog žinok.
- **PR aprašymuose** yra nuorodos į Claude sesijas (`claude.ai/code/session_…`); atsidaryti jas gali tik tu.

### El. paštas
**44 sujungimų (tie, kuriuos sujungiau tavo vardu) autoriaus lauke yra tavo asmeninis `icloud` el. paštas.** Vieša saugykla jį rodys visiems (`git log`, GitHub). Kiti 98 sujungimai – `noreply@anthropic.com`. Pasirinkimai:
1. **Susitaikyti** (dažnas sprendimas; tik rizika – šlamštas).
2. **Nuo šiol slėpti:** GitHub → Settings → **Emails** → pažymėk **Keep my email addresses private** ir **Block command line pushes that expose my email**. Tai apsaugo tik **naujus** sujungimus.
3. **Išvalyti istoriją** (norint, kad senų nebūtų): reikia perrašyti istoriją ir kurti naują saugyklą – **prarandami PR ir jų aprašymai**, nes seni PR rodo senus sujungimus. Galiu paruošti, bet rekomenduoju 2 pasirinkimą, nebent el. paštas tau svarbus.

### Darbų žurnalai (70 tikros bazės darbų paleidimų peržiūrėta)
- Tikros bazės adresas ir slaptažodis rodomi kaip `***`.
- **Projekto ID** buvo matomas funkcijų skelbimo žurnaluose (kintamasis, ne paslaptis, ir Supabase nuoroda į skydelį) – 8 paleidimuose. Jis ir taip yra viešoje svetainės programoje (`EXPO_PUBLIC_SUPABASE_URL`), bet dabar maskuojamas.
- Likusi informacija: migracijų pavadinimai (jie ir taip kode), įkeltų artefaktų dydžiai (iš jų galima spėti kopijos dydį, ~12–15 KB).
- Nematyti: eilučių skaičių, SQL išvesties, klaidų su duomenimis, el. paštų.

**Ką pataisiau (šiame PR):**
- `scripts/mask-db-url.sh` dabar maskuoja ne tik adresą ir slaptažodį, bet ir **serverio adresą, naudotoją ir projekto ID** (taip pat atkoduotą slaptažodį), kad klaidos tekstas su viena adreso dalimi nieko neatskleistų. Testai: `src/__tests__/backup-scripts.test.ts`.
- `functions-deploy.yml` maskuoja projekto ID prieš bet ką spausdindamas.
- Nauji testai (`src/__tests__/repo-safety.test.ts`) kiekvieną kartą tikrina: kiekvienas darbas su bazės adresu jį maskuoja prieš naudodamas; niekas nespausdina paslapčių (`echo`/`cat`); kopijos artefaktas viešoje saugykloje neįmanomas.
- Atsarginių kopijų darbai viešoje saugykloje **atsisako veikti** (`scripts/refuse-public-repo.sh`); automatinė migracija kopijos prašo privačioje saugykloje (`scripts/request-private-backup.sh`).
- Kitos išvesties, kurioje būtų tavo duomenys, nėra: e2e ir DB testai naudoja išgalvotus duomenis; tikra bazė liečiama tik trijų darbų (kopija, migracijos, funkcijų skelbimas), kurių išvestis aprašyta aukščiau.

Likusi rizika (nežinoma man): tavo Supabase / Cloudflare skydeliai ir jų žurnalai nėra GitHub – jie lieka privatūs.

## 5. Atsarginės kopijos po perjungimo

- Kopijos daromos privačioje saugykloje `eatntrain-backup` (kas pirmadienį, ranka ir prieš kiekvieną automatinę migraciją). Atsisiuntimas ir atkūrimas – `backup-repo/docs/ATKURIMAS.md`.
- Pagrindinėje saugykloje liks `SUPABASE_DB_URL` (migracijoms) ir naujas `BACKUP_DISPATCH_TOKEN` (tik leidžia paprašyti kopijos privačioje saugykloje; nieko daugiau). `BACKUP_PASSPHRASE` iš čia pašalinama.
- Pagrindinėje saugykloje kopijos artefakto sukurti nebegalima: jei kintamasis `BACKUP_REPO` nenustatytas ir saugykla vieša, **automatinė** migracija **sustoja** be pakeitimų; **rankinė** taikoma tik su `KOPIJA_PAS_MANE` (iki 2027-02-28) arba kai kopiją daro privati kopijų saugykla.

## 6. Licencija ir README

- `README.md` – trumpas aprašymas, kaip paleisti, kur dokumentacija, trečiųjų šalių duomenys (USDA, Open Food Facts).
- `LICENSE` – **All rights reserved**: kodas matomas, bet naudoti be raštiško leidimo negalima. Taip pat `package.json`: `"license": "UNLICENSED"`.
- Rekomendacija: **palik taip**. Pastaba: GitHub sąlygos vis tiek leidžia kitiems matyti ir „forkinti“ viešą saugyklą pačiame GitHub; tai ne leidimas naudoti kodą kitaip. Jei vėliau norėsi pasidalyti, galima pakeisti (pvz., MIT arba PolyForm Noncommercial – „naudoti ne komerciškai“). Autorius `LICENSE` faile parašytas kaip GitHub vartotojo vardas; jei nori savo vardą – pakeisk tą eilutę.
- `SECURITY.md` – kaip pranešti apie saugumo spragą (privačiai).

## 7. GitHub nustatymai viešai saugyklai

Saugyklos puslapyje (`github.com/gediminaszimaitis-sys/eatntrain`) viršuje spausk **Settings**.

### A. Prieš perjungiant arba iškart po
1. **Settings → General → Features**: nuimk varneles nuo **Wikis**, **Projects**, **Discussions** (jei nenaudoji). **Issues** palik arba nuimk – jei nori, kad nepažįstami nerašytų, nuimk.
2. **Settings → Actions → General**:
   - **Actions permissions:** **Allow gediminaszimaitis-sys, and select non-gediminaszimaitis-sys, actions and reusable workflows** → pažymėk **Allow actions created by GitHub** ir lauke įrašyk `supabase/setup-cli@*` → **Save**. (Kitų trečiųjų šalių veiksmų mes nenaudojame.)
   - **Fork pull request workflows from outside collaborators:** pasirink **Require approval for all outside collaborators** (tavo patvirtinimas kiekvienam svetimam PR prieš paleidžiant darbus).
   - **Workflow permissions:** pasirink **Read repository contents and packages permissions**; **nežymėk** „Allow GitHub Actions to create and approve pull requests“ → **Save**.
   - **Artifact and log retention:** įrašyk **14** dienų → **Save**.
3. **Settings → Secrets and variables → Actions:** **Fork pull requests niekada negauna paslapčių** (taip yra numatyta); patikrink tik, kad ten nėra paslapčių, kurių nenaudoji (po kopijų perkėlimo ištrink `BACKUP_PASSPHRASE`).
4. **Settings → Emails (tavo paskyros)** – žr. 4 skyriaus „El. paštas“, 2 variantą.

### B. Iškart po perjungimo
5. **Settings → Code security** (kairėje „Advanced Security“ arba „Code security and analysis“):
   - **Private vulnerability reporting → Enable.**
   - **Dependency graph → Enable**; **Dependabot alerts → Enable**.
   - **Secret scanning → Enable**; **Push protection → Enable** (neleis nustumti rakto į saugyklą).
6. **Settings → Rules → Rulesets → New ruleset → New branch ruleset:**
   - Name: `main`; **Enforcement status: Active**.
   - **Target branches → Add target → Include default branch.**
   - Pažymėk: **Restrict deletions**; **Block force pushes**; **Require a pull request before merging** (Required approvals: 0 – tu esi vienintelis); **Require status checks to pass** → **Add checks** → `check` ir `database` (jei jų sąraše dar nėra, pirma paleisk bet kurį PR) ; **Require branches to be up to date** – pagal norą.
   - **Bypass list:** palik tuščią (tada ir tu laikaisi taisyklių). Jei kada užstrigtų ir reikėtų apeiti – laikinai pridėk „Repository admin“.
   - **Create.**
7. **Settings → Collaborators:** nieko, išskyrus tave. **Settings → Webhooks / Deploy keys:** patikrink, kad nėra nežinomų. **Settings → Integrations → GitHub Apps** (taip pat `github.com/settings/installations`): turi būti tik Cloudflare Workers and Pages ir Claude; kitas pašalink.
8. Tavo paskyra: **Settings → Password and authentication:** dviejų žingsnių tapatybės patvirtinimas (2FA) įjungtas.

Ką tai duoda: svetimas PR gali tik pasiūlyti pakeitimą; jo darbai prasideda tik tau patvirtinus, jie **neturi paslapčių ir rašymo teisių**; į `main` nieko negalima įstumti be PR ir žalių patikrų; slapti raktai nepatenka į saugyklą.

Žinok: tavo darbai su paslaptimis (migracijos, funkcijų skelbimas) startuoja **tik** po žalios patikros tavo paties `main` šakoje (ne iš PR ir ne iš forkų); to nekeisk.

## 8. Cloudflare

1. Cloudflare → **Workers & Pages → eatntrain → Settings → Build → Branch control** → nuimk **Enable Preview Builds**. Tada nebebus nei raudono „Workers Builds“ patikrinimo PR, nei roboto komentarų (juose Cloudflare paskyros ID). Gamybinė (`main`) svetainė skelbiama kaip ir anksčiau.
2. Aplinkos kintamieji Cloudflare pusėje (`EXPO_PUBLIC_…`) lieka tik ten; saugykloje jų nėra.

## 9. Po perjungimo – kas turi būti žalia

- Atidaryk saugyklą **atsijungęs** (privačiame lange): matyti kodas, README ir licencija; **Actions** skiltyje nėra senų „kopijų/migracijų“ paleidimų.
- **Insights → Security** / **Security** skiltis: įjungta secret scanning ir privatus pranešimas.
- Paleisk bet kurį PR: `check` ir `database` žali, o tavo darbai su paslaptimis neįsijungė.

## 10. Ribos ir ko nepadariau

- Pati saugyklos matomumo, Actions ir GitHub nustatymų aš nekeičiu; viską darai tu pagal šį sąrašą.
- Nauja saugykla `eatntrain-backup` sukurta turi būti tavo; failai paruošti `backup-repo/`. Jų **dar neišbandžiau GitHub'e** (Actions šiuo metu sustabdyti). Vietoje patikrinta: skriptų testai (`npm run check`) ir workflow failų struktūra.
- Senas `backup.yml` ir kopijos skriptai šiame PR **nepašalinti** – tik tau pasakius, kad nauja kopija veikia.
