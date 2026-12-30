// Preparation method (`prep`) of a USDA food, read from its English description. Pure and self-contained
// (erasable TypeScript only), so the import script and the tests run the same code.
//
// The 13 values are the ones of reference_foods.prep (supabase/migrations/20270108090000_reference_foods_expand.sql).
// The rules are an explicit ORDERED table (first match wins). A description the table is not sure about is a DOUBT:
// `doubt: true`. The import script then needs a reviewed override for that food (data/usda/stage1-curated.csv, column prep),
// otherwise the food goes to the rejected list. Nothing is guessed silently; `unknown` is only given to foods that do not
// depend on preparation (oil, milk, cheese, bread, honey ...).
//
// The 76 foods that were in the base before 1.9 got their `prep` by hand (20270108090100_reference_data_prep.sql);
// a test checks that these rules give the same value for each of them.

export const PREP_VALUES = [
  'raw', 'dry', 'boiled', 'stewed', 'baked', 'grilled', 'pan_fried', 'deep_fried', 'breaded_fried', 'cured', 'processed', 'asis', 'unknown',
] as const;
export type Prep = (typeof PREP_VALUES)[number];

export type PrepResult = {
  prep: Prep;
  /** true when the rules are not confident: the value needs a reviewed override */
  doubt: boolean;
  /** id of the rule that decided (for the reports) */
  rule: string;
};

/** Raw foods that are eaten raw as they are (fruit, salad vegetables, herbs): `asis` instead of `raw`. */
export const ASIS_WORDS = [
  'cucumber', 'tomato', 'carrots', 'cabbage', 'pepper', 'onion', 'spinach', 'lettuce', 'celery', 'radish', 'kohlrabi', 'asparagus',
  'arugula', 'kale', 'garlic', 'leeks', 'chives', 'dill', 'parsley', 'ginger', 'endive', 'cauliflower', 'peas, green', 'beans, snap',
  'corn, sweet', 'seaweed', 'avocado',
  'banana', 'apple', 'orange', 'pear', 'grape', 'blueberr', 'strawberr', 'raspberr', 'blackberr', 'cranberr', 'currant', 'gooseberr',
  'elderberr', 'apricot', 'peach', 'nectarine', 'plum', 'cherr', 'kiwi', 'mango', 'pineapple', 'watermelon', 'melon', 'grapefruit',
  'lemon', 'lime', 'tangerine', 'fig', 'pomegranate', 'persimmon', 'papaya', 'crabapple', 'rose hips',
] as const;

/** Raw dry grains and pulses: `dry` (not yet cooked) instead of `raw`. */
const GRAIN_WORDS = /\b(rice|pasta|noodles|oats|cereals|lentils|beans|peas, split|buckwheat|quinoa|millet|bulgur|couscous|barley|semolina|macaroni|spaghetti|rye|wheat)\b/;
/** `cooked` with no method is read as boiled for these only (they are cooked in water); meat with plain `cooked` is a doubt. */
const BOILED_WHEN_COOKED = /\b(rice|pasta|noodles|oats|cereals|lentils|beans|peas|buckwheat|quinoa|millet|bulgur|couscous|barley|semolina|macaroni|spaghetti|shrimp|crustaceans|chickpeas)\b/;
/** Foods whose preparation does not matter: `unknown` when no cooking word is in the description. */
const NO_PREP = /\b(oil|milk|cheese|butter|cream|yogurt|kefir|buttermilk|bread|rolls?|honey|sugars?|syrups?|chocolate|candies|coffee|tea|nuts?|seeds?|flour|juice|beverages?|vinegar|salt|spices?|cookies?|crackers?|cake|pie|jams?|jellies|molasses|cocoa|margarine|lard|fat|whey|tofu|hummus|margarine|snacks|puddings?|ice creams?|sherbet|tortillas?|bagels?|croissants?|muffins?|doughnuts?|pretzels?|mayonnaise|catsup|mustard|dressing|egg, (white|yolk), (raw|dried)|miso|natto)\b/;
const SAUSAGE = /\b(frankfurter|sausage|bologna|salami|luncheon meat|pate|pepperoni|mortadella|knackwurst|bratwurst|kielbasa|braunschweiger|liverwurst|headcheese)\b/;

type Rule = { id: string; test: (d: string) => boolean; prep: Prep | ((d: string) => Prep); doubt?: boolean };

const has = (re: RegExp) => (d: string) => re.test(d);
const isAsis = (d: string) => ASIS_WORDS.some((w) => d.includes(w));

/** Ordered table: first match wins. Descriptions are compared in lower case. */
export const PREP_RULES: readonly Rule[] = [
  { id: 'breaded-fried', test: has(/(fried, (batter|breaded|coated)|breaded.*(fried|par fried)|(fried|frying).*(breaded|battered|coated)|batter[- ]dipped)/), prep: 'breaded_fried' },
  { id: 'fries-unprepared', test: has(/french fr(ied|ies).*(unprepared|as purchased)/), prep: 'processed' },
  { id: 'fries-baked', test: has(/french fr(ied|ies).*(oven|baked)|(baked|oven).*french fr(ied|ies)/), prep: 'baked' },
  { id: 'deep-fried', test: has(/(french fr(ied|ies)|deep[- ]fr(ied|y)|fast food, french)/), prep: 'deep_fried' },
  { id: 'raw', test: (d) => /\braw\b/.test(d) && !/\bcooked\b/.test(d), prep: (d) => (isAsis(d) ? 'asis' : GRAIN_WORDS.test(d) && !/\b(meat|chicken|turkey|beef|pork|fish|egg|shrimp|potato|sweet)\b/.test(d) ? 'dry' : 'raw') },
  { id: 'pan-fried', test: has(/(pan[- ]?fried|pan[- ]?broil|pan[- ]?brown|stir[- ]?fried|saut[eé]ed|skillet|fried, flour)/), prep: 'pan_fried' },
  { id: 'fried-plain', test: has(/\bfried\b/), prep: 'pan_fried', doubt: true },
  { id: 'dry', test: has(/\bdry\b(?! (heat|roasted))/), prep: 'dry' },
  { id: 'groats-roasted-cooked', test: has(/\b(groats|kasha|buckwheat)\b.*roasted, cooked/), prep: 'boiled' },
  { id: 'grilled', test: has(/\b(grilled|broiled|barbecued|charbroiled)\b/), prep: 'grilled' },
  { id: 'baked', test: has(/\b(baked|roasted|oven[- ]heated|dry heat|toasted)\b/), prep: 'baked' },
  { id: 'stewed', test: has(/\b(braised|stewed|stew)\b/), prep: 'stewed' },
  { id: 'boiled', test: has(/\b(boiled|boiling|steamed|poached|moist heat|simmered|microwaved|cooked with water)\b/), prep: 'boiled' },
  { id: 'canned', test: has(/\b(canned|bottled|frozen|ready-to-|prepackaged|pre-packaged|packaged)\b/), prep: 'processed' },
  { id: 'cured', test: has(/\b(cured|smoked|salted|pickled|marinated|kippered|brined|corned)\b/), prep: 'cured' },
  { id: 'dried', test: has(/\b(dried|dehydrated|uncooked)\b/), prep: 'processed' },
  { id: 'sausage', test: (d) => SAUSAGE.test(d) && !/\bcooked\b/.test(d), prep: 'processed' },
  { id: 'cooked-grain', test: (d) => /\bcooked\b/.test(d) && BOILED_WHEN_COOKED.test(d), prep: 'boiled' },
  { id: 'cooked-unspecified', test: has(/\bcooked\b/), prep: 'unknown', doubt: true },
  { id: 'no-prep-food', test: has(NO_PREP), prep: 'unknown' },
  { id: 'brewed', test: has(/\b(brewed|prepared with (tap )?water)\b/), prep: 'unknown' },
];

export function detectPrep(description: string): PrepResult {
  const d = description.toLowerCase();
  for (const r of PREP_RULES) {
    if (r.test(d)) {
      const prep = typeof r.prep === 'function' ? r.prep(d) : r.prep;
      return { prep, doubt: r.doubt === true, rule: r.id };
    }
  }
  return { prep: 'unknown', doubt: true, rule: 'no-rule' };
}
