# Apple Sveikatos importas per „Shortcuts“

> Šis tekstas yra tas pats, kuris rodomas programoje: Profilis → „Apple Sveikatos importas“ → Kaip nustatyti „Shortcuts“. Tekstų šaltinis – `src/i18n/lt.ts` (`healthImport`); keičiant vieną, pakeiskite ir kitą (tai tikrina testas).
> **Žingsniai nepatikrinti su tikru iPhone**: jie parašyti pagal serverio sutartį. Veiksmų pavadinimai gali skirtis.

Čia galite sukurti asmeninį raktą, kad iPhone programa „Shortcuts“ įrašytų jūsų svorį ir išgertą vandenį iš Apple Sveikatos. Raktas leidžia tik RAŠYTI svorį ir vandenį: jis nieko neskaito ir netrina.

## Kaip nustatyti „Shortcuts“

Nuorodą „Shortcuts“ (lietuviškai „Nuorodos“) iPhone telefone sukursite vieną kartą. Veiksmų pavadinimai anglų kalba, kaip jie rodomi programoje; skliausteliuose – lietuviški atitikmenys.

**Prieš pradėdami sukurkite raktą aukščiau ir palikite šį langą atidarytą, kol įklijuosite raktą į nuorodą. Raktas rodomas tik vieną kartą.**

1. Atidarykite programą „Shortcuts“, spauskite „+“ ir pavadinkite nuorodą „EATnTRAIN svoris“.
2. Pridėkite veiksmą „Find Health Samples“ (Rasti sveikatos mėginius). Filtrai: „Type is Body Mass“ (Kūno svoris); „Start Date is in the last 30 days“ (pirmam importui žr. žemiau); išrikiuokite pagal „Start Date“ (naujausi pirma); įjunkite „Limit“ ir įrašykite 100.
3. Pridėkite „Repeat with Each“ (Kartoti su kiekvienu) ir kartokite „Health Samples“.
4. Ciklo viduje pridėkite „Dictionary“ (Žodynas) su šiais tekstiniais raktais: kind = weight (įrašykite tekstą); value = „Repeat Item“ → „Value“; unit = „Repeat Item“ → „Unit“; date = „Format Date“ (Formatuoti datą) iš „Start Date“ su formatu „ISO 8601“; source_name = „Repeat Item“ → „Source“.
5. Ciklo viduje pridėkite „Add to Variable“ (Pridėti prie kintamojo): kintamojo pavadinimas records, pridedamas yra ką tik sukurtas žodynas.
6. Po ciklo (po „End Repeat“) pridėkite „Get Contents of URL“ (Gauti URL turinį). URL: įklijuokite adresą, parodytą šioje kortelėje. Atverkite „Show More“: Method = POST; Headers: Authorization = žodis Bearer, tarpas ir jūsų raktas; Content-Type = application/json; Request Body = JSON, jame laukas records (tipas List/Array) su kintamuoju records.
7. Pridėkite „Show Result“ (Rodyti rezultatą) su „Contents of URL“, kad matytumėte serverio atsakymą.
8. Paleiskite nuorodą ranka (▶). Atsakyme turi būti „inserted“ su skaičiumi. Tada Pokyčio ekrane svėrimai turi turėti žymą „Apple Sveikata“.
9. Vandeniui nuorodą dubliuokite („Duplicate“), pavadinkite „EATnTRAIN vanduo“, pakeiskite „Type“ į Water (Vanduo), o žodyne kind = water.
10. Automatika: „Automation“ (Automatika) → „+“ → „Personal Automation“ (Asmeninė automatika) → „Time of Day“ (Paros laikas), pvz. 21:00, kasdien → „Run Shortcut“ (Paleisti nuorodą) → jūsų nuoroda; jei yra, pasirinkite „Run Immediately“ (Paleisti iškart).

## Užrakintas telefonas

Kol iPhone užrakintas, „Sveikatos“ duomenys „Shortcuts“ neprieinami: automatika gali nepasileisti arba nieko neras, kol neatrakinsite. Po atrakinimo patikrinkite Pokyčio ekraną arba paleiskite nuorodą ranka.

## Pirmas importas porcijomis

- Vienu paleidimu serveris priima ne daugiau kaip 100 įrašų, o per dieną – ne daugiau kaip 500 importuotų įrašų.
- Vandeniui pakanka paskutinių 30 dienų (daugiau serveris vis tiek nepriims).
- Svoriui galima iki 365 dienų atgal, bet keliais paleidimais po ne daugiau kaip 100 mėginių: pirma „Start Date is in the last 90 days“, paskui „Start Date is between“ (tarp) 90 ir 180 dienų, tada 180–270, tada 270–365 dienų.
- Paleidimą saugu kartoti: jau esantys įrašai praleidžiami kaip dublikatai. Ranka įvesti įrašai niekada neperrašomi, o ištrintas importuotas įrašas neprikeliamas.

## Raktas – kaip slaptažodis

Raktas bus įrašytas pačioje nuorodoje telefone (ji sinchronizuojasi per iCloud). Elkitės su juo kaip su slaptažodžiu. Jei prarasite telefoną arba raktas pateks į svetimas rankas, čia paspauskite „Atšaukti raktą“ ir sukurkite naują.

## Ką reiškia atsakymas

Serveris grąžina „inserted“ (kiek naujų įrašų), „duplicates“ (kiek jau buvo, jie praleisti), „skipped_own“ (įrašyti pačios EATnTRAIN, praleisti) ir „rejected“ (atmesti įrašai su vietos numeriu ir priežastimi):

- bad_unit – vienetas nepažįstamas arba netinka rūšiai (svoriui kg, lb ar g; vandeniui ml, l ar fl oz).
- bad_value – skaičiaus neperskaitė arba jis nėra teigiamas.
- bad_date – data be laiko juostos; formatuokite „ISO 8601“.
- out_of_range – kiekis už ribų (svoris 20–400 kg, vanduo 1–5000 ml vienam įrašui).
- date_out_of_range – įrašas senesnis nei 365 dienos arba daugiau nei viena diena į ateitį.
- bad_kind, bad_record, bad_id – žodyne blogas „kind“ (turi būti weight arba water), pats elementas nėra žodynas arba per ilgas „id“.
- own_source arba „skipped_own“ – sukūrė pati EATnTRAIN, todėl nesikartoja.
- „unauthorized“ (401) – raktas neteisingas arba atšauktas: sukurkite naują. „daily_limit“ (429) – viršyta 500 įrašų per dieną: kartokite rytoj.

Tikslūs veiksmų pavadinimai ir ekranai skiriasi priklausomai nuo iOS versijos. Jei kuris nors žingsnis atrodo kitaip, ieškokite to paties veiksmo pagal pavadinimą.

## Serverio sutartis (techniškai)

POST `<projekto adresas>/functions/v1/health-import`, antraštė `Authorization: Bearer <raktas>`, `Content-Type: application/json`.
Kūnas: `{"records":[{"kind":"weight"|"water","value":84.3,"unit":"kg","date":"2026-12-25T08:30:00+02:00","source_name":"…"}]}` – iki 100 įrašų. Vienetai: svoriui kg, lb, g; vandeniui ml, l, fl oz. Išsami sutartis: `supabase/functions/health-import/handler.ts`.
