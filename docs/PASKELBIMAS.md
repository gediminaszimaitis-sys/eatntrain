# Paskelbimas: Supabase, GitHub, Cloudflare

Čia trumpai, kaip viskas sujungta. Žingsnius savininkui rašo asistentas po vieną dalį.

- Adresas: https://eatntrain.ntx-crm.workers.dev (`ntx-crm` – savininko Cloudflare paskyros subdomenas).
- Pirma migracija (`profiles`, `targets`) pritaikyta 2026-12-17 savininko ranka; naudotojas sukurtas Supabase skydelyje, registracija išjungta.
- Programa: Expo naršyklės versija, statinė (`npm run build:web` → `dist/`).
- Talpinimas: Cloudflare Workers Static Assets (`wrangler.jsonc`), kuria Cloudflare iš GitHub `main` šakos.
- Cloudflare kūrimo kintamieji (tik šie du, abu vieši): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY` (publishable raktas).
- GitHub paslaptis: `SUPABASE_DB_URL` (Session pooler adresas) – tik migracijų darbo srautui.
- Migracijos į tikrą bazę: GitHub → Actions → „Migracijos į tikrą bazę“ → Run workflow (šaka `main`). Pirma be patvirtinimo – parodomas planas ir kontrolinis kodas; paskui `TAIKYTI` ir kodas.
- Peržiūrų (preview) nėra. Nemokamas Workers planas: 100 000 užklausų per dieną (statiniai failai be Worker kodo šio limito neviršija; patikrink Cloudflare skydelyje).
