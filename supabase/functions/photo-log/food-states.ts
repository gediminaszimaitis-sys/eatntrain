// State of preparation of every food in the list, written down by hand (never guessed from the words of a name).
// Key: the USDA number (reference_foods.source_id). A new food has no entry here until someone adds it: its state is
// then "unknown" (no warning) and the test below fails, so it cannot be forgotten.
//   raw      raw or dry (rice, pasta, oats, raw meat ...): a cooked dish must not use it, and an unclear dish must be asked
//   cooked   cooked, boiled, roasted, baked ...
//   asis     eaten as it is (fruit, salad vegetables): never needs a question about the state
//   unknown  does not depend on cooking (oil, milk, cheese, bread, honey ...)
export type FoodState = 'raw' | 'cooked' | 'asis' | 'unknown';

export const FOOD_STATES: Record<string, FoodState> = {
  '171077': 'raw', // Chicken, broiler or fryers, breast, skinless, boneless, meat
  '171477': 'cooked', // Chicken, broilers or fryers, breast, meat only, cooked, roas
  '173627': 'raw', // Chicken, broilers or fryers, dark meat, thigh, meat only, ra
  '172388': 'cooked', // Chicken, broilers or fryers, thigh, meat only, cooked, roast
  '171098': 'raw', // Turkey, whole, breast, meat only, raw
  '171496': 'cooked', // Turkey, whole, breast, meat only, cooked, roasted
  '174030': 'raw', // Beef, ground, 90% lean meat / 10% fat, raw
  '171793': 'cooked', // Beef, ground, 90% lean meat / 10% fat, patty, cooked, pan-br
  '171819': 'raw', // Beef, round, eye of round, roast, separable lean only, trimm
  '167818': 'raw', // Pork, fresh, loin, whole, separable lean and fat, raw
  '168312': 'raw', // Pork, fresh, loin, tenderloin, separable lean and fat, raw
  '167849': 'raw', // Pork, fresh, shoulder, (Boston butt), blade (steaks), separa
  '175167': 'raw', // Fish, salmon, Atlantic, farmed, raw
  '175168': 'cooked', // Fish, salmon, Atlantic, farmed, cooked, dry heat
  '171955': 'raw', // Fish, cod, Atlantic, raw
  '171956': 'cooked', // Fish, cod, Atlantic, cooked, dry heat
  '173709': 'unknown', // Fish, tuna, light, canned in water, drained solids (Includes
  '175116': 'raw', // Fish, herring, Atlantic, raw
  '175179': 'raw', // Crustaceans, shrimp, raw
  '175180': 'cooked', // Crustaceans, shrimp, cooked
  '171287': 'raw', // Egg, whole, raw, fresh
  '173424': 'cooked', // Egg, whole, cooked, hard-boiled
  '172183': 'raw', // Egg, white, raw, fresh
  '171267': 'unknown', // Milk, reduced fat, fluid, 2% milkfat, with added vitamin A a
  '171304': 'unknown', // Yogurt, Greek, plain, whole milk
  '170894': 'unknown', // Yogurt, Greek, plain, nonfat (Includes foods for USDA's Food
  '170845': 'unknown', // Cheese, mozzarella, whole milk
  '173414': 'unknown', // Cheese, cheddar (Includes foods for USDA's Food Distribution
  '171241': 'unknown', // Cheese, gouda
  '173430': 'unknown', // Butter, without salt
  '171257': 'unknown', // Cream, sour, cultured
  '173904': 'raw', // Cereals, oats, regular and quick, not fortified, dry
  '173905': 'cooked', // Cereals, oats, regular and quick, unenriched, cooked with wa
  '170685': 'raw', // Buckwheat groats, roasted, dry
  '170686': 'cooked', // Buckwheat groats, roasted, cooked
  '168877': 'raw', // Rice, white, long-grain, regular, raw, enriched
  '168878': 'cooked', // Rice, white, long-grain, regular, enriched, cooked
  '169736': 'raw', // Pasta, dry, enriched
  '169737': 'cooked', // Pasta, cooked, enriched, without added salt
  '170026': 'raw', // Potatoes, flesh and skin, raw
  '170440': 'cooked', // Potatoes, boiled, cooked without skin, flesh, without salt
  '168482': 'raw', // Sweet potato, raw, unprepared (Includes foods for USDA's Foo
  '168484': 'cooked', // Sweet potato, cooked, boiled, without skin
  '172688': 'unknown', // Bread, whole-wheat, commercially prepared
  '172421': 'cooked', // Lentils, mature seeds, cooked, boiled, without salt
  '173757': 'cooked', // Chickpeas (garbanzo beans, bengal gram), mature seeds, cooke
  '173740': 'cooked', // Beans, kidney, all types, mature seeds, cooked, boiled, with
  '168409': 'asis', // Cucumber, with peel, raw
  '170457': 'asis', // Tomatoes, red, ripe, raw, year round average
  '170393': 'asis', // Carrots, raw
  '169975': 'asis', // Cabbage, raw
  '747447': 'raw', // Broccoli, raw
  '170108': 'asis', // Peppers, sweet, red, raw
  '170000': 'asis', // Onions, raw
  '168462': 'asis', // Spinach, raw
  '169249': 'asis', // Lettuce, green leaf, raw
  '169145': 'raw', // Beets, raw
  '169291': 'raw', // Squash, summer, zucchini, includes skin, raw
  '169251': 'raw', // Mushrooms, white, raw
  '173944': 'asis', // Bananas, raw
  '171688': 'asis', // Apples, raw, with skin (Includes foods for USDA's Food Distr
  '169917': 'asis', // Oranges, raw, navels (Includes foods for USDA's Food Distrib
  '169118': 'asis', // Pears, raw
  '174683': 'asis', // Grapes, red or green (European type, such as Thompson seedle
  '171711': 'asis', // Blueberries, raw
  '167762': 'asis', // Strawberries, raw
  '171705': 'asis', // Avocados, raw, all commercial varieties
  '171413': 'unknown', // Oil, olive, salad or cooking
  '171025': 'unknown', // Oil, sunflower, linoleic, (approx. 65%)
  '170567': 'unknown', // Nuts, almonds
  '170187': 'unknown', // Nuts, walnuts, english
  '174266': 'unknown', // Peanut butter, smooth style, with salt (Includes foods for U
  '169640': 'unknown', // Honey
  '169655': 'unknown', // Sugars, granulated
  '170273': 'unknown', // Chocolate, dark, 70-85% cacao solids
  '171890': 'unknown', // Beverages, coffee, brewed, prepared with tap water
};
