# Vienkartinis nustatymas

Vykdyk eilės tvarka. Reikšmių niekur nerašyk į pokalbį.

## A. Naujoje privačioje saugykloje `eatntrain-backup`

1. GitHub → **+** (viršuje dešinėje) → **New repository**. Pavadinimas: `eatntrain-backup`. Pasirink **Private**. Nieko nežymėk (be README, be .gitignore, be licencijos). **Create repository**.
2. Įkelk į ją katalogo `backup-repo/` turinį (iš pagrindinės saugyklos) į saugyklos **šaknį**: katalogas `.github` turi būti šaknyje, ne pakatalogyje. Lengviausia: parašyk Claude „saugykla sukurta“ – jis prijungs ją prie sesijos ir įkels failus pats. Arba pats: GitHub svetainėje **Add file → Upload files** ir nuvilk failus (paslėptą `.github` katalogą Finder'yje parodyk su `Cmd+Shift+.`).
3. **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `SUPABASE_DB_URL`. Value: Supabase → tavo projektas → **Connect** → **Session pooler** → nukopijuok adresą ir vietoje `[YOUR-PASSWORD]` įrašyk bazės slaptažodį (jį turi slaptažodžių tvarkyklėje; jei neturi – **Project Settings → Database → Reset database password**, bet tada ta pati reikšmė turi būti atnaujinta ir pagrindinės saugyklos paslaptyje `SUPABASE_DB_URL`).
   - Name: `BACKUP_PASSPHRASE`. Value: **ta pati** slaptafrazė, kuri buvo naudota iki šiol (iš slaptažodžių tvarkyklės), kad senos kopijos liktų atkuriamos. Jei jos nebeturi – sugalvok naują (bent 20 simbolių) ir išsaugok tvarkyklėje; senų kopijų tada atkurti nebegalėsi.
4. **Settings → Actions → General → Artifact and log retention**: palik 90 dienų (arba daugiau).
5. Pirmas bandymas: **Actions → Atsarginė kopija → Run workflow** (palik lauką tuščią). Turi tapti žalias, o apačioje – **Artifacts → eatntrain-backup-…**. Atsisiųsk ir pasidėk į savo kompiuterį (kaip ir anksčiau, kas kelias savaites).
6. **Actions → Atkūrimo testas → Run workflow**. Turi tapti žalias (~15–20 min.).

## B. Pagrindinėje saugykloje `eatntrain`

7. Sukurk **fine-grained** prieigos raktą: GitHub → tavo nuotrauka → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
   - Token name: `eatntrain-backup-trigger`. Expiration: 1 metai (pasižymėk kalendoriuje, kada atnaujinti).
   - Resource owner: tu. **Repository access → Only select repositories → `eatntrain-backup`** (tik ji!).
   - **Permissions → Repository permissions → Actions: Read and write**. Daugiau nieko.
   - **Generate token** ir nukopijuok reikšmę (rodoma vieną kartą).
8. Pagrindinė saugykla `eatntrain` → **Settings → Secrets and variables → Actions**:
   - **Secrets → New repository secret**: Name `BACKUP_DISPATCH_TOKEN`, Value – 7 žingsnio raktas.
   - **Variables → New repository variable**: Name `BACKUP_REPO`, Value `gediminaszimaitis-sys/eatntrain-backup`.
9. Kai tai padaryta – pasakyk Claude. Jis patikrins, kad kita automatinė migracija sėkmingai paprašo kopijos privačioje saugykloje, ir tada paruoš PR, kuris pašalina senąjį `backup.yml` ir kopijos skriptus iš pagrindinės saugyklos.
10. Po to (kai senasis `backup.yml` pašalintas) pagrindinėje saugykloje ištrink paslaptį `BACKUP_PASSPHRASE` – ji ten nebereikalinga.

## Kiek tai kainuoja

Kopija ~3–4 min., kartą per savaitę, + atkūrimo testas ~15–20 min. kartą per mėnesį. Privačiose saugyklose nemokamame plane yra 2000 min. per mėnesį; tai sudaro mažiau nei 10 %.
