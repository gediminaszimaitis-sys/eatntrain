# „Fotografuoti“: raktai ir paskelbimas (1.6b)

Šio failo žingsnius atlieka **savininkas** pats. Jokios paslapties (rakto, slaptažodžio) į pokalbį siųsti nereikia ir nevalia.
Kol raktų nėra, programa veikia kaip veikusi, o „Fotografuoti“ rodo „AI dar neįjungtas“.

## Kas kur laikoma

| Kas | Kur | Kam |
| --- | --- | --- |
| Claude API raktas | tik Supabase → Edge Functions → Secrets (`ANTHROPIC_API_KEY`) | funkcija kviečia AI |
| Apribotas Supabase raktas (`sbp_fc…`) | tik GitHub → Secrets (`SUPABASE_FUNCTIONS_TOKEN`) | GitHub paskelbia funkciją |
| Projekto numeris (Reference ID) | GitHub → Variables (`SUPABASE_PROJECT_REF`) | kuriam projektui skelbti (nėra paslaptis) |

Į programą, git ar pokalbį nepatenka nė vienas raktas.

## A. Apribotas Supabase raktas funkcijoms skelbti

Tikslas: raktas, kuris gali skelbti **tik** `eatntrain` projekto Edge Functions. Jis negali liesti duomenų bazės, raktų, kitų jūsų projektų, mokėjimų.

1. Atidarykite https://supabase.com/dashboard/account/tokens (prisijungę).
2. Spauskite **Generate new token**. Pavadinimas: `eatntrain-funkcijos`.
3. Jei forma siūlo galiojimo datą – pasirinkite trumpiausią tinkamą (pvz., 90 dienų) ir įsidėkite priminimą pasikeisti raktą. (Supabase dokumentacijoje galiojimo datos nepavyko patvirtinti: jei jos formoje nėra, raktas galios, kol jį atšauksite; tada atšaukite jį žetonų puslapyje, kai tik nebereikės.)
4. **Organizacijos / projekto aprėptis:** pasirinkite tik organizaciją, kurioje yra `eatntrain`, ir tik projektą **eatntrain**. Kitų projektų nežymėkite.
5. **Teisės (permissions):** pažymėkite tik **Edge Functions → Read and write**. Daugiau nieko (ne „Database“, ne „API keys“, ne „Project settings“, ne „Secrets“).
6. Spauskite sukurti ir nukopijuokite raktą (prasideda `sbp_fc`). Jis rodomas tik vieną kartą.
7. GitHub → repozitorija `eatntrain` → **Settings → Secrets and variables → Actions → New repository secret**. Name: `SUPABASE_FUNCTIONS_TOKEN`, Secret: įklijuokite raktą. **Add secret**.
8. Supabase → projektas **eatntrain** → **Project Settings → General** → nukopijuokite **Reference ID**.
9. GitHub → tas pats puslapis → skirtukas **Variables → New repository variable**. Name: `SUPABASE_PROJECT_REF`, Value: Reference ID. **Add variable**.

Jei skelbimas vėliau parašys „permission“ / 403 klaidą – parašykite man, kokios teisės trūksta (aš to patikrinti be rakto negaliu). Nedėkite platesnių teisių, kol nepasakysiu, kuri būtent reikalinga.

## B. Claude API raktas

1. Atidarykite https://console.anthropic.com (Claude Console; tai kita paskyra nei claude.ai) ir prisijunkite. **Svarbu: viršuje pasirinkite tą Console organizaciją, kuri susieta su jūsų „Max“ kreditais** (Settings → Organization / Billing turi rodyti tuos kreditus). Raktą kurkite tik joje, kitaip išlaidos eis iš kitos organizacijos.
2. **Settings → Billing**: **automatinį papildymą (auto-reload) palikite išjungtą**, kad išleidus kreditus niekas nebūtų nurašoma papildomai; kai kreditai baigsis, programa tiesiog parašys „nėra kreditų“. **Settings → Limits**: nustatykite mėnesio išlaidų ribą (pvz., 10 USD). Tai antra apsauga šalia mūsų ribų.
3. **API keys → Create key** (toje pačioje organizacijoje), pavadinimas `eatntrain`. Nukopijuokite raktą (rodomas vieną kartą).
4. Supabase → projektas **eatntrain** → **Edge Functions → Secrets → Add new secret**. Name: `ANTHROPIC_API_KEY`, Value: raktas. Išsaugokite.
5. (Neprivaloma) tame pačiame puslapyje galima pridėti nustatymus: `AI_MODEL` (pagal nutylėjimą `claude-sonnet-5-5`), `AI_DAY_LIMIT` (30 nuotraukų per dieną), `AI_MONTH_LIMIT` (300 per mėnesį), `ALLOWED_ORIGINS` (pagal nutylėjimą `https://eatntrain.ntx-crm.workers.dev`).

Supabase raktų (`SUPABASE_URL`, slaptasis ir viešasis raktas) pats Supabase funkcijai įdeda automatiškai; funkcija supranta ir naujus (`SUPABASE_SECRET_KEYS`, `SUPABASE_PUBLISHABLE_KEYS`), ir senus (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`) – nieko vesti nereikia.

Rakto Supabase nustatymuose po išsaugojimo nebematysite; jei pamesite – sukurkite naują ir pakeiskite.

## C. Patikra

1. GitHub → **Actions** → „Edge Function į tikrą projektą“ → **Run workflow** (šaka `main`). Turi pasibaigti žaliai ir parašyti „Funkcija paskelbta ir atsako“.
2. Tada „Fotografuoti“ ekrane (1.6c) pirmasis bandymas parodys, ar raktas veikia. Be rakto ar be kreditų ekranas parašys aiškią klaidą, o programa nesulūš.
