# Paskelbimas: Supabase, GitHub, Cloudflare

Čia trumpai, kaip viskas sujungta. Žingsnius savininkui rašo asistentas po vieną dalį.

- Adresas: https://eatntrain.ntx-crm.workers.dev (`ntx-crm` – savininko Cloudflare paskyros subdomenas).
- Pirma migracija (`profiles`, `targets`) pritaikyta 2026-12-17 savininko ranka; naudotojas sukurtas Supabase skydelyje, registracija išjungta.
- Programa: Expo naršyklės versija, statinė (`npm run build:web` → `dist/`).
- Talpinimas: Cloudflare Workers Static Assets (`wrangler.jsonc`), kuria Cloudflare iš GitHub `main` šakos.
- Cloudflare kūrimo kintamieji (tik šie du, abu vieši): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY` (publishable raktas).
- GitHub paslaptis: `SUPABASE_DB_URL` (Session pooler adresas) – tik migracijų darbo srautui.
- Migracijos į tikrą bazę – automatiškai: sujungus PR į `main` ir kai `check` (testai + `database`) žalias, pradeda veikti „Automatinės migracijos į tikrą bazę“ (Actions). Jei yra neįtaikytų migracijų: saugos patikra → užšifruota atsarginė kopija (Artifacts → `eatntrain-backup-before-migration-…`, 90 dienų) → dry-run → taikymas → patikra, kad nieko neliko. Jei migracijų nėra, nieko nevyksta. Naudoja tuos pačius paslaptis `SUPABASE_DB_URL` ir `BACKUP_PASSPHRASE`.
- Pavojinga ar neaiški migracija automatiškai netaikoma: darbo srautas raudonas, suvestinėje parašyta kodėl, nieko nepakeista. Tada rankiniu būdu: Actions → „Migracijos į tikrą bazę“ → Run workflow (šaka `main`). Pirma be patvirtinimo – parodomas planas ir kontrolinis kodas; paskui `TAIKYTI` ir kodas. Kol ji netaikyta, vėlesnės migracijos laukia (taikomos iš eilės).
- Jei kelios migracijos sujungtos greitai viena po kitos, GitHub gali praleisti tarpinį paleidimą; paskutinis taiko viską, kas dar neįtaikyta.
- Peržiūrų (preview) nėra. Nemokamas Workers planas: 100 000 užklausų per dieną (statiniai failai be Worker kodo šio limito neviršija; patikrink Cloudflare skydelyje).

Kaip pamatyti, kas įvyko po sujungimo: GitHub → Actions → „Automatinės migracijos į tikrą bazę“ → naujausias paleidimas → „Summary“. Žalia „Migracijos pritaikytos“ = bazė atnaujinta; žalia „Nieko taikyti nereikia“ = naujų migracijų nebuvo; raudona „STOP“ = migracija pavojinga ar neaiški, nieko nepakeista, taikyti rankiniu būdu.
