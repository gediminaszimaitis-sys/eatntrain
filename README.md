# EATnTRAIN

Asmeninis mitybos (EAT) registras ir patarėjas; vėliau – treniruotės (TRAIN). Dabar kuriama tik
**EAT** dalis ir tik **naršyklės** versija (Expo / React Native Web + Supabase). Tai vieno žmogaus
asmeninis projektas.

*A personal food diary and nutrition advisor (web only for now), built with Expo / React Native
Web, TypeScript and Supabase. One person's private project; the code is visible, but see the
licence below.*

## Ką daro

- Dienoraštis: maistas gramais, gėrimai mililitrais, nuotraukos analizė (AI siūlo produktą ir
  gramus, o maistines vertes skaičiuoja duomenų bazė), brūkšninis kodas, savi produktai.
- Nežinoma vertė niekada nevirsta nuliu; sumos rodo, kokia dalis duomenų žinoma.
- Kopijavimas ir planavimas į kitas dienas, receptai (kuriami).
- Lietuviška sąsaja, telefonas pirmiausia, šviesi ir tamsi tema.

Reikalavimai – `docs/SPEC.md`, užduotys – `docs/UZDUOTYS.md`, sprendimai – `docs/SPRENDIMAI.md`.

## Paleidimas (kūrėjams)

```bash
npm ci
npm run web          # naršyklėje, su eskizų duomenimis
npm run check        # tipai, lint ir vienetų testai
npm run test:e2e     # pagrindinių kelių testai (Playwright)
```

Tikrai Supabase bazei reikia projekto adreso ir **publishable** rakto (`.env.example`). Slaptų
raktų, `service_role` ar bazės slaptažodžio programoje ir repozitorijoje būti negali.

## Duomenys ir saugumas

- Repozitorijoje nėra tikrų mitybos ar svorio duomenų; testams naudojami išgalvoti.
- Kiekviena lentelė su naudotojo duomenimis turi eilučių lygio apsaugą (RLS), tikrinamą testais.
- Saugumo pranešimai: žr. `SECURITY.md`.

## Licencija

**All rights reserved.** Kodas matomas, bet jo naudoti, kopijuoti ar platinti negalima be raštiško
savininko leidimo. Žr. `LICENSE`.

## Third-party data and software

- **USDA FoodData Central** (SR Legacy, Foundation): viešasis domenas (CC0); šaltinis, versija ir
  licencija saugomi prie kiekvieno įrašo.
- **Open Food Facts**: duomenys pagal [ODbL](https://opendatacommons.org/licenses/odbl/1-0/), laikomi
  atskirai nuo savų. Kai kuriuose testuose yra mažos jų produktų ištraukos
  (`src/__tests__/fixtures/off`).
- Programinės įrangos priklausomybės – kiekviena pagal savo licenciją (`package.json`).
