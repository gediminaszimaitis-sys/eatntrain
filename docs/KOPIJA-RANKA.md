# Laikina atsarginė kopija: CSV eksportas pačiam

Kol GitHub minutės neatsinaujino, kopiją pasidarai pats: kiekvienos lentelės CSV iš Supabase skydelio. Failuose – **tikri tavo duomenys**: laikyk juos tik savo kompiuteryje ar privačiame „iCloud“ aplanke, **niekada ne git saugykloje, ne pokalbyje, ne el. laiške**.

## 1. Ką eksportuoti

Supabase skydelis → tavo projektas → kairėje **Table Editor** → viršuje kairėje pasirink schemą (`public`) → paspausk lentelę → viršuje dešinėje **Export** → **Export table as CSV**. Failą pervadink pagal lentelę (pvz. `log_entries.csv`) ir sudėk į vieną aplanką su data, pvz. `eatntrain-kopija-2026-12-22`.

| # | Schema | Lentelė | Kas joje |
| --- | --- | --- | --- |
| 1 | `public` | `log_entries` | **Dienoraštis** (visi įrašai, įskaitant ištrintus ir planuotus) – svarbiausia |
| 2 | `public` | `foods` | Savi produktai |
| 3 | `public` | `portions` | Porcijos (savos ir bendros USDA; savos – kur `user_id` nėra tuščias) |
| 4 | `public` | `recipes` | Receptai |
| 5 | `public` | `recipe_items` | Receptų ingredientai |
| 6 | `public` | `targets` | Tikslai |
| 7 | `public` | `profiles` | Profilis (ūgis, gimimo metai, aktyvumas ir pan.) |
| 8 | `public` | `ai_usage` | AI naudojimas (kiek nuotraukų, kaina) |
| 9 | `public` | `off_foods` | Open Food Facts kešas (produktai, kuriuos jau ieškojai) |
| 10 | `public` | `off_calls` | Užklausų į Open Food Facts žurnalas (menkavertis, bet įtrauk, kad kopija būtų visa) |
| 11 | `auth` | `users` | Prisijungimai (el. paštas, slaptažodžio santrauka). Schemą viršuje pakeisk iš `public` į `auth`. **Ypač slaptas failas.** |
| 12 | `auth` | `identities` | Prisijungimo būdai (kartu su `users`) |

**Nereikia:** `reference_foods` (USDA produktai – atkuriami iš git) ir `supabase_migrations` / kitų sisteminių lentelių (migracijų sąrašą atkuria git).

Kitų lentelių `public` schemoje neturi būti. Patikrink: SQL Editor →

```sql
select tablename from pg_tables where schemaname = 'public' order by 1;
```

Turi grįžti būtent šios 11: `ai_usage`, `foods`, `log_entries`, `off_calls`, `off_foods`, `portions`, `profiles`, `recipe_items`, `recipes`, `reference_foods`, `targets` (pastaroji `reference_foods` – ta, kurios nereikia). Jei yra kita – parašyk man.

## 2. Kaip patikrinti, ar eksportas pilnas

**a) Eilučių skaičiai.** Supabase → **SQL Editor** → **New query** → įklijuok ir spausk **Run**:

```sql
select 'ai_usage' as lentele, count(*) as eilutes from public.ai_usage
union all select 'foods', count(*) from public.foods
union all select 'log_entries', count(*) from public.log_entries
union all select 'off_calls', count(*) from public.off_calls
union all select 'off_foods', count(*) from public.off_foods
union all select 'portions', count(*) from public.portions
union all select 'profiles', count(*) from public.profiles
union all select 'recipe_items', count(*) from public.recipe_items
union all select 'recipes', count(*) from public.recipes
union all select 'targets', count(*) from public.targets
union all select 'auth.users', count(*) from auth.users
union all select 'auth.identities', count(*) from auth.identities
order by 1;
```

Užsirašyk skaičius. Kiekvieną CSV atsidaryk **Numbers** (arba Excel): eilučių skaičius **be antraštės eilutės** turi būti lygus skaičiui iš užklausos. (Neskaičiuok eilučių su `wc -l`: pastabų laukuose gali būti eilučių lūžių.)

**b) Dienoraščio suma** (dar vienas patikrinimas, kad nenutrūko eilutės viduryje). SQL Editor:

```sql
select count(*) as irasai,
       count(*) filter (where deleted_at is not null) as istrinti,
       round(sum(kcal)::numeric, 1) as kcal_suma,
       min(local_date) as nuo, max(local_date) as iki
from public.log_entries;
```

Numbers'e `log_entries.csv` tos pačios reikšmės: `kcal` stulpelio suma (SUM), eilučių skaičius, `deleted_at` ne tuščių skaičius, mažiausia ir didžiausia `local_date`. Turi sutapti. (Kcal sumos skirtumas iki 0,1 dėl apvalinimo – gerai.)

**c) Prieš migraciją** (žingsnis e): dar kartą paleisk a) užklausą. Jei kuri nors lentelė pasikeitė (pvz. įvedei naujų įrašų), tą lentelę eksportuok iš naujo ir pakeisk failą.

## 3. Ko tas eksportas neduoda

- Tai **duomenų kopija**, ne pilnas atkūrimas vienu mygtuku: iš CSV atkurti galima, bet rankiniu būdu (naujame projekte, importuojant lenteles iš eilės). Užšifruoto pilno atkūrimo dar neturime, kol nėra privačios kopijų saugyklos.
- Kopija atspindi tik tą akimirką, kai eksportavai.
- Nuotraukų nelaikome (jos lieka pokalbyje).

## 4. Su kuo tai susiję

Šis laikinas kelias leidžia pritaikyti rankinę migraciją viešoje saugykloje (žr. `docs/VIESA-SAUGYKLA.md`, 2 skyrius): paleidžiant „Migracijos į tikrą bazę“ lauke „Kopiją padariau pats“ įrašai `KOPIJA_PAS_MANE`. Galioja iki 2027-02-28 ir tik kol nenustatytas `BACKUP_REPO`.
