# eatntrain-backup (PRIVATI saugykla)

Čia daromos ir laikomos **užšifruotos** EATnTRAIN duomenų bazės atsarginės kopijos. Pati programa yra
kitoje (viešoje) saugykloje `eatntrain`; čia nėra programos kodo.

**Ši saugykla visada turi likti PRIVATI.** Kopijos laikomos kaip „Artifacts“, o viešos saugyklos
artefaktus gali atsisiųsti bet kuris prisijungęs GitHub naudotojas. Jei saugykla taptų vieša, darbai
patys nebeveiktų (pirmas žingsnis tai patikrina).

## Kas čia yra

| Failas | Paskirtis |
| --- | --- |
| `.github/workflows/backup.yml` | Kas pirmadienį, ranka, arba kai pagrindinės saugyklos automatinė migracija prašo kopijos prieš keisdama bazę. Skaito iš bazės, nieko nekeičia, užšifruoja ir laiko 90 dienų. |
| `.github/workflows/restore-test.yml` | Atkūrimo testas su **išgalvotais** duomenimis (be paslapčių): kopija, bazės ištuštinimas, atkūrimas, kiekvienos lentelės kiekvienos eilutės palyginimas. Kartą per mėnesį ir kai keičiasi skriptai. |
| `scripts/` | Kopijos darymo, tikrinimo ir slaptų reikšmių slėpimo skriptai (ką naudoja darbai). |
| `docs/NUSTATYMAS.md` | Vienkartinis nustatymas: kokias paslaptis sukurti ir iš kur paimti. |
| `docs/ATKURIMAS.md` | Kaip atsisiųsti kopiją ir atkurti ją naujame Supabase projekte. |

## Paslaptys (Settings → Secrets and variables → Actions)

- `SUPABASE_DB_URL` – tikros bazės Session pooler adresas.
- `BACKUP_PASSPHRASE` – kopijų slaptafrazė (bent 20 simbolių). Be jos kopijos neatkursi.

Jokių kitų. Reikšmių niekada nerašyk į pokalbį ar failus.
