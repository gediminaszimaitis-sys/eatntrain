# Lietuviški patiekalai, sudaryti iš USDA ingredientų (1.9 PR 2)

Sugeneruota `scripts/usda/compose-lt.mjs` iš `src/domain/lt-dishes.ts`. Nekeiskite ranka.

**Tai tipinių naminių receptų ĮVERČIAI, ne matavimai.** Kiekiai yra prielaidos. Kiekvienas patiekalas turi duomenų tipą `composed` ir turi būti rodomas kaip įvertis („Įvertinta“), niekada kaip patikrintas produktas. Ingredientų vertės yra iš USDA FoodData Central (CC0 1.0), skaičiuojama esama receptų skaičiavimo funkcija (`recipeNutrition`). Jei kurio nors ingrediento vertė nežinoma, patiekalo ta vertė yra nežinoma (null), ne mažesnis skaičius.

## Bendros prielaidos

- Ingredientų kiekiai yra visam receptui (gramais, kaip surašyta), jų sumą papildo pridėtas vanduo (be maistinių verčių). Galutinis patiekalo svoris = (ingredientai + vanduo) x išeigos koeficientas. Kepant ar troškinant koeficientas mažesnis už 1 (išgaruoja vanduo), virinant apie 1.
- Į kepamus patiekalus įskaičiuotas tik aliejus, kuris susigeria. Aliejus, likęs keptuvėje, neskaičiuojamas.
- Druska įskaičiuota. Prieskoniai, žolelės, česnakas, mielės, kmynai ir raugas nevertinti.
- Patiekalai patiekiami be padažų ir be grietinės, jei nenurodyta kitaip.
- Į patiekalo pavadinimą neįtraukti prekių ženklai, o paruošimo būdas parašytas po kablelio.

## Patiekalai

### Cepelinai su mėsa, virti

- source_id: `LT-cepelinai`, išeiga 0.93, galutinis svoris 1367 g (receptas 1470 g), 129.2 kcal / 100 g
- Ingredientai: Bulvės, žalios (su žieve) 900 g, Bulvės, virtos be žievės 150 g, Kiaulienos faršas, žalias 350 g, Svogūnas 60 g, Druska, valgomoji 10 g
- Prielaidos: Apie 85 % žalių tarkuotų bulvių ir 15 % virtų, įdaras iš kiaulienos faršo su svogūnu, be padažo. Išspaustas bulvių vanduo lieka už svorio. Be spirgučių ir grietinės.

### Šaltibarščiai su kefyru ir kiaušiniu

- source_id: `LT-saltibarsciai`, išeiga 1, galutinis svoris 1444 g (receptas 1444 g), 42 kcal / 100 g
- Ingredientai: Kefyras, liesas, natūralus 600 g, Burokėlis, virtas 150 g, Agurkas (su žieve) 100 g, Svogūnų laiškai 30 g, Krapai, švieži 10 g, Kiaušinis, kietai virtas 100 g, Grietinė (apie 19 % riebumo) 50 g, Druska, valgomoji 4 g, vanduo 400 g
- Prielaidos: Kefyras liesas, pridėta apie 400 g vandens. Be virtų bulvių, kurios patiekiamos atskirai. Grietinė 19 % riebumo.

### Barščiai su bulvėmis ir grietine

- source_id: `LT-barsciai`, išeiga 0.88, galutinis svoris 1956 g (receptas 2223 g), 30.2 kcal / 100 g
- Ingredientai: Burokėlis, žalias 300 g, Bulvės, žalios (su žieve) 200 g, Morka 80 g, Svogūnas 60 g, Saulėgrąžų aliejus 15 g, Grietinė (apie 19 % riebumo) 60 g, Druska, valgomoji 8 g, vanduo 1500 g
- Prielaidos: Be mėsos ir be kaulų sultinio, vanduo verdant garuoja. Grietinės šaukštas įdėtas į lėkštę.

### Šviežių kopūstų sriuba su kiauliena

- source_id: `LT-kopustu-sriuba`, išeiga 0.9, galutinis svoris 2484 g (receptas 2760 g), 31.9 kcal / 100 g
- Ingredientai: Kopūstas baltagūžis 400 g, Bulvės, žalios (su žieve) 250 g, Morka 80 g, Svogūnas 60 g, Kiaulienos mentė, žalia 150 g, Saulėgrąžų aliejus 10 g, Druska, valgomoji 10 g, vanduo 1800 g
- Prielaidos: Kiauliena be kaulo (mentė), neriebi dalis sriuboje. Be grietinės.

### Rauginti kopūstai sriuboje su šonine

- source_id: `LT-raugintu-kopustu-sriuba`, išeiga 0.9, galutinis svoris 2165 g (receptas 2406 g), 37.3 kcal / 100 g
- Ingredientai: Raugintų kopūstų salotos (rauginti kopūstai) 400 g, Bulvės, žalios (su žieve) 250 g, Šoninė (bekonas), žalia 100 g, Svogūnas 60 g, Morka 80 g, Saulėgrąžų aliejus 10 g, Druska, valgomoji 6 g, vanduo 1500 g
- Prielaidos: Rauginti kopūstai nenuplauti, šoninė verdama sriuboje, be grietinės.

### Vištienos sriuba su makaronais ir daržovėmis

- source_id: `LT-vistienos-sriuba-su-makaronais`, išeiga 1.05, galutinis svoris 3014 g (receptas 2870 g), 35.6 kcal / 100 g
- Ingredientai: Vištienos šlaunelė be odos, žalia 400 g, Morka 100 g, Svogūnas 60 g, Bulvės, žalios (su žieve) 200 g, Makaronai, sausi 100 g, Druska, valgomoji 10 g, vanduo 2000 g
- Prielaidos: Vištienos šlaunelės be odos, mėsa lieka sriuboje, makaronai susigeria vandens.

### Bulvių kugelis su šonine, keptas

- source_id: `LT-bulviu-kugelis`, išeiga 0.87, galutinis svoris 1260 g (receptas 1448 g), 126.9 kcal / 100 g
- Ingredientai: Bulvės, žalios (su žieve) 1000 g, Šoninė (bekonas), žalia 150 g, Svogūnas 80 g, Kiaušinis (visas), žalias 110 g, Pienas 2 % riebumo 100 g, Druska, valgomoji 8 g
- Prielaidos: Šoninė žalia, supjaustyta, keptas orkaitėje. Be grietinės. Kepant prarandama apie 13 % svorio.

### Bulviniai blynai, kepti keptuvėje

- source_id: `LT-bulviniai-blynai`, išeiga 0.82, galutinis svoris 825 g (receptas 1006 g), 153 kcal / 100 g
- Ingredientai: Bulvės, žalios (su žieve) 800 g, Svogūnas 60 g, Kiaušinis (visas), žalias 55 g, Kvietiniai miltai (balti, universalūs) 40 g, Druska, valgomoji 6 g, Saulėgrąžų aliejus 45 g
- Prielaidos: Į blynus susigeria apie 45 g aliejaus iš 800 g bulvių, kepant prarandama apie 18 % svorio. Be grietinės.

### Balandėliai su mėsa ir ryžiais, troškinti

- source_id: `LT-balandeliai`, išeiga 0.9, galutinis svoris 1656 g (receptas 1840 g), 107.6 kcal / 100 g
- Ingredientai: Kopūstas baltagūžis 600 g, Jautienos faršas (apie 15 % riebumo), žalias 250 g, Kiaulienos faršas, žalias 250 g, Baltieji ryžiai (ilgagrūdžiai), virti 150 g, Druska, valgomoji 10 g, Svogūnas 80 g, Morka 80 g, Saulėgrąžų aliejus 20 g, vanduo 400 g
- Prielaidos: Mėsos įdaras pusė jautienos, pusė kiaulienos su virtais ryžiais. Troškinama su daržovėmis ir trupučiu vandens, be grietinės padažo.

### Kibinai su mėsa, kepti

- source_id: `LT-kibinai`, išeiga 0.87, galutinis svoris 1012 g (receptas 1163 g), 320.5 kcal / 100 g
- Ingredientai: Kvietiniai miltai (balti, universalūs) 500 g, Sviestas, nesūdytas 100 g, Kiaušinis (visas), žalias 55 g, Pienas 2 % riebumo 100 g, Jautienos faršas (apie 15 % riebumo), žalias 250 g, Svogūnas 100 g, Druska, valgomoji 8 g, vanduo 50 g
- Prielaidos: Tikrų kibinų įdaras yra aviena, USDA bazėje jos nėra, todėl imtas jautienos faršas (15 % riebumo). Tešla sviestinė, kepta orkaitėje.

### Vėdarai su bulvėmis ir šonine, kepti

- source_id: `LT-vedarai`, išeiga 0.88, galutinis svoris 1641 g (receptas 1865 g), 132.7 kcal / 100 g
- Ingredientai: Bulvės, žalios (su žieve) 1500 g, Šoninė (bekonas), žalia 250 g, Svogūnas 100 g, Druska, valgomoji 15 g
- Prielaidos: Žarna (kiaulės plonoji žarna) nevertinama, nes maistinės vertės joje mažai. Tarkuotos bulvės, šoninė ir svogūnas kepami orkaitėje.

### Šakotis, kepintas

- source_id: `LT-sakotis`, išeiga 0.8, galutinis svoris 1200 g (receptas 1500 g), 409 kcal / 100 g
- Ingredientai: Kiaušinis (visas), žalias 600 g, Sviestas, nesūdytas 250 g, Cukrus, baltas 250 g, Kvietiniai miltai (balti, universalūs) 300 g, Grietinė (apie 19 % riebumo) 100 g
- Prielaidos: Apie 12 kiaušinių, tešla kepama sluoksniais, kepant išgaruoja apie 20 % svorio. Be glajaus ir be vanilės.

### Koldūnai su mėsa, virti

- source_id: `LT-kolduniai-su-mesa`, išeiga 1.08, galutinis svoris 1353 g (receptas 1253 g), 204.1 kcal / 100 g
- Ingredientai: Kvietiniai miltai (balti, universalūs) 400 g, Kiaušinis (visas), žalias 55 g, Kiaulienos faršas, žalias 250 g, Jautienos faršas (apie 15 % riebumo), žalias 250 g, Svogūnas 80 g, Druska, valgomoji 8 g, vanduo 210 g
- Prielaidos: Tešla iš miltų, kiaušinio ir vandens, apie 45 % tešlos ir 55 % įdaro. Virti vandenyje susigeria apie 8 % vandens. Be sviesto ir grietinės.

### Virtiniai su bulvėmis, virti

- source_id: `LT-virtiniai-su-bulvemis`, išeiga 1.08, galutinis svoris 1429 g (receptas 1323 g), 164.3 kcal / 100 g
- Ingredientai: Kvietiniai miltai (balti, universalūs) 400 g, Kiaušinis (visas), žalias 55 g, Bulvės, virtos be žievės 600 g, Svogūnas 80 g, Saulėgrąžų aliejus 30 g, Druska, valgomoji 8 g, vanduo 150 g
- Prielaidos: Tešla iš miltų, kiaušinio ir vandens. Įdaras iš virtų bulvių tyrės su pakepintu svogūnu. Be spirgučių ir grietinės.

### Virtiniai su varške, virti

- source_id: `LT-virtiniai-su-varske`, išeiga 1.08, galutinis svoris 1288 g (receptas 1193 g), 172.3 kcal / 100 g
- Ingredientai: Kvietiniai miltai (balti, universalūs) 400 g, Kiaušinis (visas), žalias 110 g, Varškė (kreminis varškės sūris), kreminė, riebi 500 g, Cukrus, baltas 30 g, Druska, valgomoji 3 g, vanduo 150 g
- Prielaidos: Varškė kreminė (apie 4 % riebumo), vienas kiaušinis tešloje ir vienas įdare. Be grietinės.

### Kiaulienos ir jautienos kotletai, kepti

- source_id: `LT-kotletai`, išeiga 0.85, galutinis svoris 751 g (receptas 883 g), 269.1 kcal / 100 g
- Ingredientai: Kiaulienos faršas, žalias 300 g, Jautienos faršas (apie 15 % riebumo), žalias 300 g, Svogūnas 80 g, Kiaušinis (visas), žalias 55 g, Vakarinė bandelė, balta 60 g, Pienas 2 % riebumo 50 g, Saulėgrąžų aliejus 30 g, Druska, valgomoji 8 g
- Prielaidos: Pusė kiaulienos, pusė jautienos, bandelė pamirkyta piene, kepant prarandama apie 15 % svorio, susigeria apie 30 g aliejaus.

### Silkė pataluose (šuba)

- source_id: `LT-silke-pataluose`, išeiga 1, galutinis svoris 1803 g (receptas 1803 g), 186.4 kcal / 100 g
- Ingredientai: Silkė (Atlanto), marinuota 300 g, Bulvės, virtos be žievės 400 g, Morka 200 g, Burokėlis, virtas 400 g, Svogūnas 100 g, Kiaušinis, kietai virtas 150 g, Majonezas (apie 70 % riebalų) 250 g, Druska, valgomoji 3 g
- Prielaidos: Silkė marinuota, majonezas 70 % riebumo. Morkos paimtos žalios (USDA virtų morkų nėra pasirinktų produktų sąraše), virtos jos skiriasi nedaug.

### Juoda ruginė duona, naminė

- source_id: `LT-juoda-rugine-duona`, išeiga 0.92, galutinis svoris 1145 g (receptas 1245 g), 207.2 kcal / 100 g
- Ingredientai: Ruginiai miltai (tamsūs) 600 g, Kvietiniai miltai (balti, universalūs) 100 g, Cukrus, baltas 15 g, Druska, valgomoji 10 g, vanduo 520 g
- Prielaidos: Rauginta tešla be riešutų, kmynų ir salyklo, apie 85 % tamsių ruginių ir 15 % kvietinių miltų, mielių ir raugo vertė nevertinta. Kepant išgaruoja apie 8 % svorio.

### Glaistytas varškės sūrelis

- source_id: `LT-varskes-surelis`, išeiga 1, galutinis svoris 670 g (receptas 670 g), 267.3 kcal / 100 g
- Ingredientai: Varškė (kreminis varškės sūris), kreminė, riebi 400 g, Cukrus, baltas 80 g, Sviestas, nesūdytas 40 g, Pieninis šokoladas 150 g
- Prielaidos: Varškė kreminė (apie 4 % riebumo), saldinta, sviestas masei, šokolado glajus yra apie 20 % svorio.

### Virtos bulvės su spirgučiais ir svogūnais

- source_id: `LT-bulves-su-spirgucais`, išeiga 1, galutinis svoris 753 g (receptas 753 g), 133.3 kcal / 100 g
- Ingredientai: Bulvės, virtos be žievės 600 g, Šoninė (bekonas), keptas keptuvėje 100 g, Svogūnas 50 g, Druska, valgomoji 3 g
- Prielaidos: Spirgučiai iš keptos šoninės kartu su jos riebalais, svogūnas žalias.

### Grikių košė su svogūnais ir spirgučiais

- source_id: `LT-grikiai-su-spirgucais`, išeiga 1, galutinis svoris 779 g (receptas 779 g), 129.1 kcal / 100 g
- Ingredientai: Grikiai (skrudinti), virti 600 g, Šoninė (bekonas), keptas keptuvėje 60 g, Svogūnas 100 g, Saulėgrąžų aliejus 15 g, Druska, valgomoji 4 g
- Prielaidos: Grikiai virti vandenyje, svogūnai pakepinti aliejuje, spirgučiai iš keptos šoninės.

### Makaronai su jautienos faršu ir pomidorais

- source_id: `LT-makaronai-su-farsu`, išeiga 0.9, galutinis svoris 945 g (receptas 1050 g), 146.9 kcal / 100 g
- Ingredientai: Makaronai, virti 400 g, Jautienos faršas (apie 15 % riebumo), žalias 250 g, Svogūnas 80 g, Pomidoras 300 g, Saulėgrąžų aliejus 15 g, Druska, valgomoji 5 g
- Prielaidos: Makaronai virti, padažas iš jautienos faršo, svogūno ir šviežių pomidorų, be sūrio.

### Troškinti kopūstai su kiauliena

- source_id: `LT-troskinti-kopustai-su-mesa`, išeiga 0.68, galutinis svoris 1012 g (receptas 1488 g), 113.6 kcal / 100 g
- Ingredientai: Kopūstas baltagūžis 800 g, Kiaulienos mentė, žalia 300 g, Svogūnas 80 g, Morka 80 g, Saulėgrąžų aliejus 20 g, Druska, valgomoji 8 g, vanduo 200 g
- Prielaidos: Švieži kopūstai, kiaulienos mentė be kaulo, troškinama apie 1,5 val., išgaruoja apie trečdalis svorio. Be pomidorų pastos.

### Sklindžiai su obuoliais, kepti

- source_id: `LT-sklindziai`, išeiga 0.88, galutinis svoris 735 g (receptas 835 g), 248.6 kcal / 100 g
- Ingredientai: Kvietiniai miltai (balti, universalūs) 250 g, Kiaušinis (visas), žalias 55 g, Pienas 2 % riebumo 150 g, Cukrus, baltas 20 g, Obuolys (su žieve) 300 g, Saulėgrąžų aliejus 60 g
- Prielaidos: Tešla lietinė, obuolių griežinėliai, į tešlą susigeria apie 60 g aliejaus iš 250 g miltų.

### Lietiniai blynai, kepti

- source_id: `LT-lietiniai-blynai`, išeiga 0.92, galutinis svoris 734 g (receptas 798 g), 204.7 kcal / 100 g
- Ingredientai: Kvietiniai miltai (balti, universalūs) 250 g, Kiaušinis (visas), žalias 110 g, Pienas 2 % riebumo 400 g, Saulėgrąžų aliejus 20 g, Cukrus, baltas 15 g, Druska, valgomoji 3 g
- Prielaidos: Du kiaušiniai, apie 20 g aliejaus susigeria į keptuvę ir blynus, be įdaro ir be padažo.

### Varškės apkepas su razinomis, keptas

- source_id: `LT-varskes-apkepas`, išeiga 0.9, galutinis svoris 756 g (receptas 840 g), 192 kcal / 100 g
- Ingredientai: Varškė (kreminis varškės sūris), kreminė, riebi 500 g, Kiaušinis (visas), žalias 110 g, Manų kruopos (kvietinės), sausos 50 g, Cukrus, baltas 60 g, Sviestas, nesūdytas 20 g, Grietinė (apie 19 % riebumo) 50 g, Razinos 50 g
- Prielaidos: Kreminė varškė, manų kruopos, du kiaušiniai, kepama orkaitėje, išgaruoja apie 10 % svorio.

### Varškėčiai (varškės blynai), kepti

- source_id: `LT-varskeciai`, išeiga 0.9, galutinis svoris 644 g (receptas 715 g), 212.5 kcal / 100 g
- Ingredientai: Varškė (kreminis varškės sūris), kreminė, riebi 500 g, Kiaušinis (visas), žalias 55 g, Kvietiniai miltai (balti, universalūs) 80 g, Cukrus, baltas 40 g, Saulėgrąžų aliejus 40 g
- Prielaidos: Kreminė varškė, vienas kiaušinis, apie 40 g aliejaus susigeria į blynelius, be grietinės.

### Žemaičių blynai su mėsa, kepti

- source_id: `LT-zemaiciu-blynai`, išeiga 0.82, galutinis svoris 974 g (receptas 1188 g), 179.4 kcal / 100 g
- Ingredientai: Bulvės, žalios (su žieve) 800 g, Kiaulienos faršas, žalias 250 g, Svogūnas 80 g, Saulėgrąžų aliejus 50 g, Druska, valgomoji 8 g
- Prielaidos: Bulvių tešla (be miltų), kiaulienos faršo įdaras su svogūnu, apie 50 g aliejaus susigeria kepant.

### Obuolių pyragas, naminis

- source_id: `LT-obuoliu-pyragas`, išeiga 0.85, galutinis svoris 1330 g (receptas 1565 g), 256.5 kcal / 100 g
- Ingredientai: Kvietiniai miltai (balti, universalūs) 250 g, Kiaušinis (visas), žalias 165 g, Cukrus, baltas 200 g, Sviestas, nesūdytas 150 g, Obuolys (su žieve) 800 g
- Prielaidos: Trys kiaušiniai, apie 800 g obuolių su žieve, be cinamono ir be glajaus. Kepant išgaruoja apie 15 % svorio.

### Bulvių apkepas su jautienos faršu

- source_id: `LT-bulviu-apkepas-su-farsu`, išeiga 0.9, galutinis svoris 1090 g (receptas 1211 g), 132.4 kcal / 100 g
- Ingredientai: Bulvės, virtos be žievės 700 g, Jautienos faršas (apie 15 % riebumo), žalias 250 g, Svogūnas 80 g, Pienas 2 % riebumo 100 g, Kiaušinis (visas), žalias 55 g, Sviestas, nesūdytas 20 g, Druska, valgomoji 6 g
- Prielaidos: Bulvių tyrė su pienu, faršas pakepintas su svogūnu, viršus apipiltas kiaušiniu, be sūrio.

### Kepta duona (ruginė, gruzdinta)

- source_id: `LT-kepta-duona`, išeiga 0.95, galutinis svoris 345 g (receptas 363 g), 379 kcal / 100 g
- Ingredientai: Ruginė duona (JAV tipo, šviesi) 300 g, Saulėgrąžų aliejus 60 g, Druska, valgomoji 3 g
- Prielaidos: Ruginė duona pjaustoma juostelėmis ir kepama aliejuje, susigeria apie 60 g aliejaus, česnakas nevertintas (jo nėra sąraše). Naudota JAV ruginė duona, kuri yra šviesesnė už lietuvišką.

### Tinginys (sausainių pyragas)

- source_id: `LT-tinginys`, išeiga 1, galutinis svoris 950 g (receptas 950 g), 470.3 kcal / 100 g
- Ingredientai: Sausainiai „Marie“ (arbatiniai) 400 g, Sviestas, nesūdytas 200 g, Sutirštintas pienas su cukrumi 200 g, Kakava, sausa (nesaldinta) 50 g, Graikiniai riešutai 100 g
- Prielaidos: Nekepamas pyragas: arbatiniai sausainiai, sviestas, sutirštintas pienas su cukrumi, kakava, graikiniai riešutai.
