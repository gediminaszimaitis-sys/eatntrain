// Lithuanian dishes composed from USDA ingredients (task 1.9, PR 2). Pure data + the arithmetic: the numbers come from the
// EXISTING recipe calculation (recipeNutrition, src/domain/recipe.ts), never from the AI. Every dish is a TYPICAL HOME RECIPE
// ESTIMATE: the amounts below are assumptions (docs: data/usda/composed-assumptions.md), not measured values, so the dish
// is stored with data_type 'composed' and must be shown as an estimate ("Įvertinta"), never as a verified food.
//
// Amounts are of the raw/ready ingredients as listed, `waterG` is added water (no nutrients, only weight) and `yieldFactor`
// is the weight of the finished dish divided by the weight of everything that went in (< 1 when it loses water in baking or
// frying, about 1 when boiled). The final weight is round((sum of ingredients + water) * yieldFactor).
import { recipeNutrition } from './recipe.ts';
import type { NutrientValues } from './entry-totals.ts';

export type DishItem = { fdc: number; grams: number };
export type Dish = {
  /** `LT-<slug>`, the source_id of reference_foods (must match ^LT-[a-z0-9-]+$) */
  slug: string;
  lt_name: string;
  aliases: string;
  food_group: string;
  /** reviewed prep of the finished dish */
  prep: 'boiled' | 'stewed' | 'baked' | 'pan_fried' | 'deep_fried' | 'processed' | 'asis' | 'cured';
  common: boolean;
  items: DishItem[];
  waterG: number;
  yieldFactor: number;
  /** the typical-recipe assumptions of THIS dish, plain Lithuanian, no ';' */
  assumptions: string;
};

// USDA ingredients (fdc_id) used below. All of them are in data/usda/foods.csv or data/usda/stage1-foods.csv (a test checks it).
export const ING = {
  potatoRaw: 170026, potatoBoiled: 170440, wheatFlour: 168894, ryeFlourDark: 168885, egg: 171287, eggBoiled: 173424,
  milk2: 171267, sourCream: 171257, butter: 173430, sunflowerOil: 171025, onion: 170000, salt: 173468, porkGround: 167902,
  beefGround15: 171796, beetRaw: 169145, beetBoiled: 169146, cucumber: 168409, dill: 172233, springOnion: 170005, kefir: 170904,
  carrot: 170393, cabbage: 169975, herringPickled: 175118, mayo: 171009, apple: 171688, baconRaw: 168277, baconFried: 168322,
  curd: 172179, sugar: 169655, raisins: 168165, buckwheatCooked: 170686, pastaCooked: 169737, pastaDry: 169736, porkShoulder: 167843,
  chickenThigh: 173627, semolina: 168933, tomato: 170457, cocoa: 169593, walnuts: 170187, condensedMilk: 171275, milkChocolate: 167587,
  mariaBiscuit: 171867, riceCooked: 168878, ryeBread: 172684, sauerkraut: 169279, dinnerRoll: 172793,
} as const;
const I = ING;
const g = (fdc: number, grams: number): DishItem => ({ fdc, grams });

export const DISHES: Dish[] = [
  {
    slug: 'LT-cepelinai', lt_name: 'Cepelinai su mėsa, virti', aliases: 'cepelinai|didžkukuliai|bulviniai cepelinai', food_group: 'patiekalai', prep: 'boiled', common: true,
    items: [g(I.potatoRaw, 900), g(I.potatoBoiled, 150), g(I.porkGround, 350), g(I.onion, 60), g(I.salt, 10)], waterG: 0, yieldFactor: 0.93,
    assumptions: 'Apie 85 % žalių tarkuotų bulvių ir 15 % virtų, įdaras iš kiaulienos faršo su svogūnu, be padažo. Išspaustas bulvių vanduo lieka už svorio. Be spirgučių ir grietinės.',
  },
  {
    slug: 'LT-saltibarsciai', lt_name: 'Šaltibarščiai su kefyru ir kiaušiniu', aliases: 'šaltibarščiai|šalti barščiai|šaltibarščiai su bulvėmis', food_group: 'sriubos', prep: 'asis', common: true,
    items: [g(I.kefir, 600), g(I.beetBoiled, 150), g(I.cucumber, 100), g(I.springOnion, 30), g(I.dill, 10), g(I.eggBoiled, 100), g(I.sourCream, 50), g(I.salt, 4)], waterG: 400, yieldFactor: 1,
    assumptions: 'Kefyras liesas, pridėta apie 400 g vandens. Be virtų bulvių, kurios patiekiamos atskirai. Grietinė 19 % riebumo.',
  },
  {
    slug: 'LT-barsciai', lt_name: 'Barščiai su bulvėmis ir grietine', aliases: 'barščiai|karšti barščiai|raudonieji barščiai', food_group: 'sriubos', prep: 'boiled', common: true,
    items: [g(I.beetRaw, 300), g(I.potatoRaw, 200), g(I.carrot, 80), g(I.onion, 60), g(I.sunflowerOil, 15), g(I.sourCream, 60), g(I.salt, 8)], waterG: 1500, yieldFactor: 0.88,
    assumptions: 'Be mėsos ir be kaulų sultinio, vanduo verdant garuoja. Grietinės šaukštas įdėtas į lėkštę.',
  },
  {
    slug: 'LT-kopustu-sriuba', lt_name: 'Šviežių kopūstų sriuba su kiauliena', aliases: 'kopūstų sriuba|kopūstienė|šviežių kopūstų sriuba', food_group: 'sriubos', prep: 'boiled', common: false,
    items: [g(I.cabbage, 400), g(I.potatoRaw, 250), g(I.carrot, 80), g(I.onion, 60), g(I.porkShoulder, 150), g(I.sunflowerOil, 10), g(I.salt, 10)], waterG: 1800, yieldFactor: 0.9,
    assumptions: 'Kiauliena be kaulo (mentė), neriebi dalis sriuboje. Be grietinės.',
  },
  {
    slug: 'LT-raugintu-kopustu-sriuba', lt_name: 'Rauginti kopūstai sriuboje su šonine', aliases: 'rauginti kopūstai|raugintų kopūstų sriuba|rūgštynė kopūstų', food_group: 'sriubos', prep: 'boiled', common: false,
    items: [g(I.sauerkraut, 400), g(I.potatoRaw, 250), g(I.baconRaw, 100), g(I.onion, 60), g(I.carrot, 80), g(I.sunflowerOil, 10), g(I.salt, 6)], waterG: 1500, yieldFactor: 0.9,
    assumptions: 'Rauginti kopūstai nenuplauti, šoninė verdama sriuboje, be grietinės.',
  },
  {
    slug: 'LT-vistienos-sriuba-su-makaronais', lt_name: 'Vištienos sriuba su makaronais ir daržovėmis', aliases: 'vištienos sriuba|vištienos sultinys su makaronais', food_group: 'sriubos', prep: 'boiled', common: false,
    items: [g(I.chickenThigh, 400), g(I.carrot, 100), g(I.onion, 60), g(I.potatoRaw, 200), g(I.pastaDry, 100), g(I.salt, 10)], waterG: 2000, yieldFactor: 1.05,
    assumptions: 'Vištienos šlaunelės be odos, mėsa lieka sriuboje, makaronai susigeria vandens.',
  },
  {
    slug: 'LT-bulviu-kugelis', lt_name: 'Bulvių kugelis su šonine, keptas', aliases: 'kugelis|bulvių kugelis|bulvių apkepas su šonine', food_group: 'patiekalai', prep: 'baked', common: true,
    items: [g(I.potatoRaw, 1000), g(I.baconRaw, 150), g(I.onion, 80), g(I.egg, 110), g(I.milk2, 100), g(I.salt, 8)], waterG: 0, yieldFactor: 0.87,
    assumptions: 'Šoninė žalia, supjaustyta, keptas orkaitėje. Be grietinės. Kepant prarandama apie 13 % svorio.',
  },
  {
    slug: 'LT-bulviniai-blynai', lt_name: 'Bulviniai blynai, kepti keptuvėje', aliases: 'bulviniai blynai|bulvių plokštainiai|bulviniai blyneliai|tarkuotų bulvių blynai', food_group: 'patiekalai', prep: 'pan_fried', common: true,
    items: [g(I.potatoRaw, 800), g(I.onion, 60), g(I.egg, 55), g(I.wheatFlour, 40), g(I.salt, 6), g(I.sunflowerOil, 45)], waterG: 0, yieldFactor: 0.82,
    assumptions: 'Į blynus susigeria apie 45 g aliejaus iš 800 g bulvių, kepant prarandama apie 18 % svorio. Be grietinės.',
  },
  {
    slug: 'LT-balandeliai', lt_name: 'Balandėliai su mėsa ir ryžiais, troškinti', aliases: 'balandėliai|įdaryti kopūstų lapai', food_group: 'patiekalai', prep: 'stewed', common: true,
    items: [g(I.cabbage, 600), g(I.beefGround15, 250), g(I.porkGround, 250), g(I.riceCooked, 150), g(I.salt, 10), g(I.onion, 80), g(I.carrot, 80), g(I.sunflowerOil, 20)], waterG: 400, yieldFactor: 0.9,
    assumptions: 'Mėsos įdaras pusė jautienos, pusė kiaulienos su virtais ryžiais. Troškinama su daržovėmis ir trupučiu vandens, be grietinės padažo.',
  },

  {
    slug: 'LT-kibinai', lt_name: 'Kibinai su mėsa, kepti', aliases: 'kibinai|kibinas|karaimų kibinai', food_group: 'patiekalai', prep: 'baked', common: true,
    items: [g(I.wheatFlour, 500), g(I.butter, 100), g(I.egg, 55), g(I.milk2, 100), g(I.beefGround15, 250), g(I.onion, 100), g(I.salt, 8)], waterG: 50, yieldFactor: 0.87,
    assumptions: 'Tikrų kibinų įdaras yra aviena, USDA bazėje jos nėra, todėl imtas jautienos faršas (15 % riebumo). Tešla sviestinė, kepta orkaitėje.',
  },
  {
    slug: 'LT-vedarai', lt_name: 'Vėdarai su bulvėmis ir šonine, kepti', aliases: 'vėdarai|bulviniai vėdarai|bulvių dešra', food_group: 'patiekalai', prep: 'baked', common: false,
    items: [g(I.potatoRaw, 1500), g(I.baconRaw, 250), g(I.onion, 100), g(I.salt, 15)], waterG: 0, yieldFactor: 0.88,
    assumptions: 'Žarna (kiaulės plonoji žarna) nevertinama, nes maistinės vertės joje mažai. Tarkuotos bulvės, šoninė ir svogūnas kepami orkaitėje.',
  },
  {
    slug: 'LT-sakotis', lt_name: 'Šakotis, kepintas', aliases: 'šakotis|baumkuchen|bokštelis', food_group: 'saldumynai ir užkandžiai', prep: 'baked', common: false,
    items: [g(I.egg, 600), g(I.butter, 250), g(I.sugar, 250), g(I.wheatFlour, 300), g(I.sourCream, 100)], waterG: 0, yieldFactor: 0.8,
    assumptions: 'Apie 12 kiaušinių, tešla kepama sluoksniais, kepant išgaruoja apie 20 % svorio. Be glajaus ir be vanilės.',
  },
  {
    slug: 'LT-kolduniai-su-mesa', lt_name: 'Koldūnai su mėsa, virti', aliases: 'koldūnai|koldūnai su mėsa|lietuviški koldūnai', food_group: 'patiekalai', prep: 'boiled', common: true,
    items: [g(I.wheatFlour, 400), g(I.egg, 55), g(I.porkGround, 250), g(I.beefGround15, 250), g(I.onion, 80), g(I.salt, 8)], waterG: 210, yieldFactor: 1.08,
    assumptions: 'Tešla iš miltų, kiaušinio ir vandens, apie 45 % tešlos ir 55 % įdaro. Virti vandenyje susigeria apie 8 % vandens. Be sviesto ir grietinės.',
  },
  {
    slug: 'LT-virtiniai-su-bulvemis', lt_name: 'Virtiniai su bulvėmis, virti', aliases: 'virtiniai|virtiniai su bulvėmis|bulviniai virtiniai', food_group: 'patiekalai', prep: 'boiled', common: false,
    items: [g(I.wheatFlour, 400), g(I.egg, 55), g(I.potatoBoiled, 600), g(I.onion, 80), g(I.sunflowerOil, 30), g(I.salt, 8)], waterG: 150, yieldFactor: 1.08,
    assumptions: 'Tešla iš miltų, kiaušinio ir vandens. Įdaras iš virtų bulvių tyrės su pakepintu svogūnu. Be spirgučių ir grietinės.',
  },
  {
    slug: 'LT-virtiniai-su-varske', lt_name: 'Virtiniai su varške, virti', aliases: 'virtiniai su varške|varškės virtiniai|saldūs virtiniai', food_group: 'patiekalai', prep: 'boiled', common: false,
    items: [g(I.wheatFlour, 400), g(I.egg, 110), g(I.curd, 500), g(I.sugar, 30), g(I.salt, 3)], waterG: 150, yieldFactor: 1.08,
    assumptions: 'Varškė kreminė (apie 4 % riebumo), vienas kiaušinis tešloje ir vienas įdare. Be grietinės.',
  },
  {
    slug: 'LT-kotletai', lt_name: 'Kiaulienos ir jautienos kotletai, kepti', aliases: 'kotletai|mėsos kotletai|mėsos kukuliai|kepti kotletai', food_group: 'patiekalai', prep: 'pan_fried', common: true,
    items: [g(I.porkGround, 300), g(I.beefGround15, 300), g(I.onion, 80), g(I.egg, 55), g(I.dinnerRoll, 60), g(I.milk2, 50), g(I.sunflowerOil, 30), g(I.salt, 8)], waterG: 0, yieldFactor: 0.85,
    assumptions: 'Pusė kiaulienos, pusė jautienos, bandelė pamirkyta piene, kepant prarandama apie 15 % svorio, susigeria apie 30 g aliejaus.',
  },
  {
    slug: 'LT-silke-pataluose', lt_name: 'Silkė pataluose (šuba)', aliases: 'silkė pataluose|šuba|silkė po kailiu', food_group: 'patiekalai', prep: 'processed', common: true,
    items: [g(I.herringPickled, 300), g(I.potatoBoiled, 400), g(I.carrot, 200), g(I.beetBoiled, 400), g(I.onion, 100), g(I.eggBoiled, 150), g(I.mayo, 250), g(I.salt, 3)], waterG: 0, yieldFactor: 1,
    assumptions: 'Silkė marinuota, majonezas 70 % riebumo. Morkos paimtos žalios (USDA virtų morkų nėra pasirinktų produktų sąraše), virtos jos skiriasi nedaug.',
  },
  {
    slug: 'LT-juoda-rugine-duona', lt_name: 'Juoda ruginė duona, naminė', aliases: 'juoda duona|ruginė duona|juoda ruginė duona|lietuviška duona', food_group: 'duona ir kepiniai', prep: 'baked', common: true,
    items: [g(I.ryeFlourDark, 600), g(I.wheatFlour, 100), g(I.sugar, 15), g(I.salt, 10)], waterG: 520, yieldFactor: 0.92,
    assumptions: 'Rauginta tešla be riešutų, kmynų ir salyklo, apie 85 % tamsių ruginių ir 15 % kvietinių miltų, mielių ir raugo vertė nevertinta. Kepant išgaruoja apie 8 % svorio.',
  },
  {
    slug: 'LT-varskes-surelis', lt_name: 'Glaistytas varškės sūrelis', aliases: 'varškės sūrelis|glaistytas sūrelis|varškės batonėlis', food_group: 'saldumynai ir užkandžiai', prep: 'processed', common: true,
    items: [g(I.curd, 400), g(I.sugar, 80), g(I.butter, 40), g(I.milkChocolate, 150)], waterG: 0, yieldFactor: 1,
    assumptions: 'Varškė kreminė (apie 4 % riebumo), saldinta, sviestas masei, šokolado glajus yra apie 20 % svorio.',
  },
  {
    slug: 'LT-bulves-su-spirgucais', lt_name: 'Virtos bulvės su spirgučiais ir svogūnais', aliases: 'bulvės su spirgučiais|spirgučiai su bulvėmis', food_group: 'patiekalai', prep: 'boiled', common: false,
    items: [g(I.potatoBoiled, 600), g(I.baconFried, 100), g(I.onion, 50), g(I.salt, 3)], waterG: 0, yieldFactor: 1,
    assumptions: 'Spirgučiai iš keptos šoninės kartu su jos riebalais, svogūnas žalias.',
  },
  {
    slug: 'LT-grikiai-su-spirgucais', lt_name: 'Grikių košė su svogūnais ir spirgučiais', aliases: 'grikiai su spirgučiais|grikių košė su svogūnais|grikiai su mėsa', food_group: 'grūdai ir kruopos', prep: 'boiled', common: false,
    items: [g(I.buckwheatCooked, 600), g(I.baconFried, 60), g(I.onion, 100), g(I.sunflowerOil, 15), g(I.salt, 4)], waterG: 0, yieldFactor: 1,
    assumptions: 'Grikiai virti vandenyje, svogūnai pakepinti aliejuje, spirgučiai iš keptos šoninės.',
  },
  {
    slug: 'LT-makaronai-su-farsu', lt_name: 'Makaronai su jautienos faršu ir pomidorais', aliases: 'makaronai su faršu|makaronai su mėsa|spagečiai su mėsos padažu', food_group: 'patiekalai', prep: 'stewed', common: true,
    items: [g(I.pastaCooked, 400), g(I.beefGround15, 250), g(I.onion, 80), g(I.tomato, 300), g(I.sunflowerOil, 15), g(I.salt, 5)], waterG: 0, yieldFactor: 0.9,
    assumptions: 'Makaronai virti, padažas iš jautienos faršo, svogūno ir šviežių pomidorų, be sūrio.',
  },
  {
    slug: 'LT-troskinti-kopustai-su-mesa', lt_name: 'Troškinti kopūstai su kiauliena', aliases: 'troškinti kopūstai|troškinti kopūstai su mėsa|kopūstai su mėsa', food_group: 'patiekalai', prep: 'stewed', common: false,
    items: [g(I.cabbage, 800), g(I.porkShoulder, 300), g(I.onion, 80), g(I.carrot, 80), g(I.sunflowerOil, 20), g(I.salt, 8)], waterG: 200, yieldFactor: 0.68,
    assumptions: 'Švieži kopūstai, kiaulienos mentė be kaulo, troškinama apie 1,5 val., išgaruoja apie trečdalis svorio. Be pomidorų pastos.',
  },
  {
    slug: 'LT-sklindziai', lt_name: 'Sklindžiai su obuoliais, kepti', aliases: 'sklindžiai|obuolių sklindžiai|spurgos su obuoliais', food_group: 'saldumynai ir užkandžiai', prep: 'deep_fried', common: false,
    items: [g(I.wheatFlour, 250), g(I.egg, 55), g(I.milk2, 150), g(I.sugar, 20), g(I.apple, 300), g(I.sunflowerOil, 60)], waterG: 0, yieldFactor: 0.88,
    assumptions: 'Tešla lietinė, obuolių griežinėliai, į tešlą susigeria apie 60 g aliejaus iš 250 g miltų.',
  },
  {
    slug: 'LT-lietiniai-blynai', lt_name: 'Lietiniai blynai, kepti', aliases: 'blynai|lietiniai blynai|plonieji blynai|naminiai blynai', food_group: 'patiekalai', prep: 'pan_fried', common: true,
    items: [g(I.wheatFlour, 250), g(I.egg, 110), g(I.milk2, 400), g(I.sunflowerOil, 20), g(I.sugar, 15), g(I.salt, 3)], waterG: 0, yieldFactor: 0.92,
    assumptions: 'Du kiaušiniai, apie 20 g aliejaus susigeria į keptuvę ir blynus, be įdaro ir be padažo.',
  },
  {
    slug: 'LT-varskes-apkepas', lt_name: 'Varškės apkepas su razinomis, keptas', aliases: 'varškės apkepas|varškės pudingas|apkepas su varške', food_group: 'saldumynai ir užkandžiai', prep: 'baked', common: true,
    items: [g(I.curd, 500), g(I.egg, 110), g(I.semolina, 50), g(I.sugar, 60), g(I.butter, 20), g(I.sourCream, 50), g(I.raisins, 50)], waterG: 0, yieldFactor: 0.9,
    assumptions: 'Kreminė varškė, manų kruopos, du kiaušiniai, kepama orkaitėje, išgaruoja apie 10 % svorio.',
  },
  {
    slug: 'LT-varskeciai', lt_name: 'Varškėčiai (varškės blynai), kepti', aliases: 'varškėčiai|varškės blyneliai|sūrniki|varškės blynai', food_group: 'saldumynai ir užkandžiai', prep: 'pan_fried', common: true,
    items: [g(I.curd, 500), g(I.egg, 55), g(I.wheatFlour, 80), g(I.sugar, 40), g(I.sunflowerOil, 40)], waterG: 0, yieldFactor: 0.9,
    assumptions: 'Kreminė varškė, vienas kiaušinis, apie 40 g aliejaus susigeria į blynelius, be grietinės.',
  },
  {
    slug: 'LT-zemaiciu-blynai', lt_name: 'Žemaičių blynai su mėsa, kepti', aliases: 'žemaičių blynai|bulviniai blynai su mėsa|bulviniai blynai su įdaru', food_group: 'patiekalai', prep: 'pan_fried', common: false,
    items: [g(I.potatoRaw, 800), g(I.porkGround, 250), g(I.onion, 80), g(I.sunflowerOil, 50), g(I.salt, 8)], waterG: 0, yieldFactor: 0.82,
    assumptions: 'Bulvių tešla (be miltų), kiaulienos faršo įdaras su svogūnu, apie 50 g aliejaus susigeria kepant.',
  },
  {
    slug: 'LT-obuoliu-pyragas', lt_name: 'Obuolių pyragas, naminis', aliases: 'obuolių pyragas|šarlotė|naminis obuolių pyragas', food_group: 'saldumynai ir užkandžiai', prep: 'baked', common: true,
    items: [g(I.wheatFlour, 250), g(I.egg, 165), g(I.sugar, 200), g(I.butter, 150), g(I.apple, 800)], waterG: 0, yieldFactor: 0.85,
    assumptions: 'Trys kiaušiniai, apie 800 g obuolių su žieve, be cinamono ir be glajaus. Kepant išgaruoja apie 15 % svorio.',
  },
  {
    slug: 'LT-bulviu-apkepas-su-farsu', lt_name: 'Bulvių apkepas su jautienos faršu', aliases: 'bulvių apkepas|apkepas su faršu|bulvių apkepas su mėsa', food_group: 'patiekalai', prep: 'baked', common: false,
    items: [g(I.potatoBoiled, 700), g(I.beefGround15, 250), g(I.onion, 80), g(I.milk2, 100), g(I.egg, 55), g(I.butter, 20), g(I.salt, 6)], waterG: 0, yieldFactor: 0.9,
    assumptions: 'Bulvių tyrė su pienu, faršas pakepintas su svogūnu, viršus apipiltas kiaušiniu, be sūrio.',
  },
  {
    slug: 'LT-kepta-duona', lt_name: 'Kepta duona (ruginė, gruzdinta)', aliases: 'kepta duona|gruzdinta duona|kepta duona su česnaku', food_group: 'saldumynai ir užkandžiai', prep: 'deep_fried', common: true,
    items: [g(I.ryeBread, 300), g(I.sunflowerOil, 60), g(I.salt, 3)], waterG: 0, yieldFactor: 0.95,
    assumptions: 'Ruginė duona pjaustoma juostelėmis ir kepama aliejuje, susigeria apie 60 g aliejaus, česnakas nevertintas (jo nėra sąraše). Naudota JAV ruginė duona, kuri yra šviesesnė už lietuvišką.',
  },
  {
    slug: 'LT-tinginys', lt_name: 'Tinginys (sausainių pyragas)', aliases: 'tinginys|sausainių pyragas|šokoladinis tinginys', food_group: 'saldumynai ir užkandžiai', prep: 'processed', common: false,
    items: [g(I.mariaBiscuit, 400), g(I.butter, 200), g(I.condensedMilk, 200), g(I.cocoa, 50), g(I.walnuts, 100)], waterG: 0, yieldFactor: 1,
    assumptions: 'Nekepamas pyragas: arbatiniai sausainiai, sviestas, sutirštintas pienas su cukrumi, kakava, graikiniai riešutai.',
  },
];

/** per 100 g of a USDA ingredient, by fdc_id; undefined when the ingredient is not in the base */
export type Per100Lookup = (fdc: number) => NutrientValues | undefined;

export type ComposedDish = {
  dish: Dish;
  finalWeightG: number;
  per100: NutrientValues;
  /** the whole recipe (g) */
  totalG: number;
};

export const dishTotalG = (d: Dish): number => d.items.reduce((s, i) => s + i.grams, 0) + d.waterG;
export const dishFinalWeightG = (d: Dish): number => Math.round(dishTotalG(d) * d.yieldFactor);

/** The values per 100 g of a dish, with the existing recipe calculation. An unknown ingredient value makes the dish value null. */
export function composeDish(dish: Dish, per100Of: Per100Lookup): ComposedDish {
  const items = dish.items.map((i) => {
    const per100 = per100Of(i.fdc);
    if (!per100) throw new Error(`${dish.slug}: ingredient ${i.fdc} is not in the base`);
    return { grams: i.grams, per100 };
  });
  const finalWeightG = dishFinalWeightG(dish);
  const r = recipeNutrition(items, 1, finalWeightG);
  if (!r.per100) throw new Error(`${dish.slug}: no final weight`);
  return { dish, finalWeightG, per100: r.per100, totalG: dishTotalG(dish) };
}

export const LICENSE_TEXT = 'sudaryta iš USDA ingredientų (CC0 1.0)';
/** `composition` jsonb of reference_foods: ingredients as source_id (USDA fdc_id) and grams, plus the assumptions (at most 4000 characters). */
export function compositionJson(dish: Dish): string {
  return JSON.stringify({ items: dish.items.map((i) => ({ source_id: String(i.fdc), grams: i.grams })), assumptions: dish.assumptions });
}
