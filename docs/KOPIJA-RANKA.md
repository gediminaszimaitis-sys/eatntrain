# Laikina atsarginė kopija: vienas failas su visomis lentelėmis

Naudojama, kol privačioje saugykloje `eatntrain-backup` dar nėra automatinės užšifruotos kopijos (žr. `docs/VIESA-SAUGYKLA.md`).
Kopiją daro savininkas pats, prieš kiekvieną ranka paleidžiamą migraciją. Galioja iki 2027-02-28.

Kopija yra **vienas CSV failas**, kurio vienoje ląstelėje (stulpelis `all_tables_json`) yra visų 11 `public` lentelių eilutės JSON pavidalu.
Kopijoje **nėra** prisijungimo duomenų (`auth` lentelių): žmonės turi egzistuoti naujoje bazėje su tais pačiais id.

## 0. Greitas būdas: Profilis → „Atsisiųsti visus duomenis“

Programoje (naršyklėje, ir telefone): **Profilis → Visi mano duomenys → Atsisiųsti visus duomenis**. Gaunamas vienas failas `eatntrain-kopija-YYYY-MM-DD.json` (diena pagal Vilniaus laiką), to paties formato `eatntrain-json-copy-1` kaip SQL būdo kopija, tik be CSV apvalkalo. Jame tik **tavo** eilutės (jas programa skaito per RLS, kito naudotojo duomenų nemato). Failas su tikrais duomenimis: laikyk tik savo kompiuteryje, ne GitHub ir ne pokalbyje.

- Baigus ekrane parodomi **eilučių skaičiai pagal lentelę**: palygink su 2 žingsniu žemiau (`portions` rodomos tik tavo, be bendrų USDA porcijų).
- Failas nepateikiamas, jei nors vienos lentelės nepavyko perskaityti iki galo (nėra dalinės kopijos): rodoma klaida ir „Bandyti dar kartą“.
- `off_foods` ir `reference_food_map` turi tik tai, į ką rodo tavo įrašai ir receptai. **`off_calls` visada tuščias** (tai serverio skaitiklis, ne tavo duomenys; programa jo net negali skaityti). Atkūrimas (`scripts/json-copy-restore.sh`) tuščią `off_calls` priima ir palieka 14 pastovių vietų kaip yra; **trūkstamas lentelės raktas** vis tiek atmetamas.
- Atkurti iš šio failo galima taip pat kaip iš paprasto `.json` (žr. 3 skyrių): `scripts/json-copy-restore.sh "BAZĖS_ADRESAS" eatntrain-kopija-2026-12-24.json`.
- SQL būdas (1 skyrius) lieka atsarginiu: jis paima **visas** lentelių eilutes, taip pat ir kitų naudotojų, jei jų būtų.

## 1. Kaip padaryti kopiją per Supabase SQL

1. Supabase → **SQL Editor** → **New query**.
2. Įklijuok visą failo `scripts/json-copy-export.sql` turinį ir spausk **Run**.
3. Rezultate spausk **Export → Download CSV**. Failą išsaugok savo kompiuteryje, **ne** GitHub ir ne pokalbyje.

## 2. Kaip patikrinti, kad kopija pilna

1. Raktai: naujame užklausos lange paleisk
   `select jsonb_object_keys(all_tables_json) from (<ta pati užklausa>) q;` arba tiesiog atsidaryk failą: turi būti 11 lentelių pavadinimų
   (`log_entries, foods, portions, recipes, recipe_items, targets, profiles, ai_usage, off_foods, off_calls, measurements`).
2. Eilučių skaičius bazėje:
   ```sql
   select 'log_entries' t, count(*) from public.log_entries union all select 'foods', count(*) from public.foods
   union all select 'portions', count(*) from public.portions union all select 'recipes', count(*) from public.recipes
   union all select 'recipe_items', count(*) from public.recipe_items union all select 'targets', count(*) from public.targets
   union all select 'profiles', count(*) from public.profiles union all select 'ai_usage', count(*) from public.ai_usage
   union all select 'off_foods', count(*) from public.off_foods union all select 'off_calls', count(*) from public.off_calls union all select 'measurements', count(*) from public.measurements;
   ```
   Tie patys skaičiai turi būti faile: `select key, jsonb_array_length(value) from jsonb_each(<failo JSON>)`.
   `portions` bazėje gali turėti daugiau eilučių (bendri USDA porcijų įrašai); kopijoje jie yra, atkuriami tik tavo.
3. Užsirašyk skaičius (pvz. 6 / 1 / 16 / 0 / 0 / 1 / 0 / 6 / 0 / 14 / 0; paskutinis – `measurements`, svoris ir vanduo) ir kopijos datą.

Tavo 2026-12 kopija: faile nėra raktų `format` ir `reference_food_map` (jie pridėti vėliau). Atkūrimas veikia ir be jų.

## 3. Kaip atkurti

Reikia: tuščios bazės su pritaikytomis migracijomis (`supabase/migrations`), žmonių `auth.users` lentelėje su tais pačiais id, `psql` ir `python3`.

```bash
scripts/json-copy-restore.sh "BAZĖS_ADRESAS" kopija.csv
```

Scenarijus viską daro vienoje transakcijoje: arba įrašo viską, arba nieko (`Restore FAILED: nothing was written.`).
Jis sustoja, jei:

- kuri nors iš 11 lentelių jau turi savo duomenų (`off_calls` 14 vietų yra visada ir perrašomos; bendros USDA porcijos neskaičiuojamos);
- kopijoje yra žmogus, kurio nėra `auth.users` (kitas id: pakeisk seną id naujuoju visame JSON faile ir paleisk iš naujo);
- trūksta kurios nors iš lentelių (išskyrus `measurements`: **senas failas, padarytas prieš atsirandant svorio ir vandens lentelei, jos rakto neturi, ir tai leidžiama – lentelė lieka tuščia**; trūkstantis bet kurios kitos lentelės raktas vis tiek atmetamas); receptų sudedamoji dalis rodo USDA produktą, kurio šioje bazėje nėra.

Eilutės grąžinamos tokios, kokios buvo (kcal ir kitos išsaugotos vertės nepersiskaičiuojamos). Naudojama `jsonb_populate_recordset`.

### Kitas projektas: USDA produktų id skiriasi

USDA (`reference_foods`) produktai kiekviename projekte turi savus id. Jie surandami pagal `source` + `source_id`:

- naujesnėje kopijoje žemėlapis yra pačiame faile (`reference_food_map`);
- senesnei kopijai žemėlapį iš **senos** bazės pasidaryk užklausa `scripts/json-copy-refmap.sql` ir duok kaip trečią argumentą:
  `scripts/json-copy-restore.sh "BAZĖS_ADRESAS" kopija.csv zemelapis.csv`.

Dienoraščio įrašas, kurio USDA produkto nerandama, išsaugo pavadinimą ir vertes, tik ryšys išvalomas. Jei jo nerandama recepto sudedamajai daliai, atkūrimas sustoja.

### Paprastas .json failas

Vietoj CSV galima duoti ir paprastą `.json` failą su ta pačia JSON reikšme: scenarijus supras abu.

## 4. Atkūrimo testas

`scripts/test-json-copy.sh` (paleidžiamas `scripts/test-db-plain.sh` ir CI darbe `database`) su **išgalvotais** duomenimis:
padaro tą pačią kopiją, ištrina 11 lentelių, atkuria ir lygina kiekvienos eilutės kontrolinę sumą. Taip pat tikrina: atkūrimas į netuščią bazę atmetamas
ir nieko nekeičia; nežinomas žmogus atmetamas; blogas failas atmetamas; veikia `.json`; naujame projekte pakeisti USDA id surandami (su žemėlapiu faile ir su atskiru žemėlapio failu).
Programos eksportas dabar reikalauja visų lentelių, įskaitant `measurements` (jos migracija pritaikyta 2026-12-24). Jei bazė kurios nors lentelės neturi, eksportas sustoja ir failo nėra (dalinio failo niekada nebūna). Mechanizmas kitai lentelei paliktas: kai migracija su nauja lentele sujungiama anksčiau, nei ją pritaikai, tą lentelę tame pačiame PR įrašoma į `OPTIONAL_TABLES` (`src/data/export.ts`) ir į tipą `OptionalTable` (`src/domain/json-copy.ts`). Tada programa praleidžia tik tą lentelę, kai bazė jos dar neturi (PostgREST `PGRST205`, Postgres `42P01` arba 404 „relation does not exist“): failas be to rakto, ekrane „dar nėra“, o atkūrimas tą raktą turi laikyti tuščiu. Bet kuri kita klaida vis tiek sustabdo visą eksportą. Kai migracija pritaikyta, lentelė išimama iš sąrašo.

**Apple Health importas** (1.4b): `measurements` eilutės dabar turi stulpelius `source` ir `external_key`, ir jie keliauja kopijoje (SQL eksportas ir programos failas ima visas eilutės reikšmes). Senas failas be tų stulpelių atkuriamas: visos jo eilutės tampa `manual` (`scripts/json-copy-restore.sql` pats įrašo trūkstamą `source`). **Raktų lentelė `health_import_keys` į kopiją sąmoningai nededama** (ji turi tik rakto hash, o hash neturi keliauti kopijose): po atkūrimo Profilyje reikia susikurti naują raktą ir įrašyti jį į „Shortcuts“ automatiką.

Taip pat (4e): **programos failas** surenkamas tuo pačiu programos kodu (`src/data/export.ts`, `src/domain/json-copy.ts`; `scripts/json-copy-app-file.mjs`), atkuriamas į išvalytą bazę ir kiekvienos lentelės (be `off_calls`) kontrolinė suma sutampa; failas be `off_calls` rakto atmetamas; (4f) senas failas be `measurements` rakto atkuriamas (lentelė lieka tuščia), o failas be kito rakto (pvz. `targets`) atmetamas, ir `measurements` eilutė nežinomam žmogui atmetama. `supabase/tests/export.test.mjs` (darbas `database`, tikras PostgREST) tikrina, kad naudotojas B faile nemato nė vienos A eilutės.

## 5. Ko ta kopija neduoda

- Ji nešifruota: laikyk tik savo kompiuteryje (ir slaptažodžiais apsaugotame diske).
- Neįtraukti prisijungimai (`auth`), failai (nuotraukų nėra) ir Edge Function paslaptys.
- Tai ne automatinė kopija: ją darai pats prieš kiekvieną migraciją.

## 6. Su kuo tai susiję

`docs/VIESA-SAUGYKLA.md` (eiga a–f), `scripts/manual-migration-gate.sh` (žodis `KOPIJA_PAS_MANE`), `docs/SPRENDIMAI.md`.
