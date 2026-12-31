import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { dateTiny } from '../src/features/eat/day-label';
import { openLog, vilniusDay } from './helpers';

const yesterday = vilniusDay(1);
const tabBarTop = async (page: Page) =>
  (await page.getByRole('tab', { name: lt.tabs.day }).boundingBox())!.y;

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} theme: layout`, () => {
    test.use({ colorScheme: scheme });

    test('Diena: the compact header (kcal tile + three rings), the meals with sums, then the water and weight tiles; the first entry is reachable', async ({ page }) => {
      await page.goto('/');
      const header = (await page.getByTestId('day-header').boundingBox())!;
      expect(header.height).toBeLessThan(200); // compact, not a big ring
      await expect(page.getByTestId('day-kcal-ring')).toHaveCount(0); // the old big-ring top of the sketch is gone
      const kcal = (await page.getByTestId('tile-kcal').boundingBox())!;
      const rings: number[] = [];
      for (const m of ['protein', 'fat', 'carbs']) rings.push((await page.getByTestId(`tile-${m}`).boundingBox())!.x);
      expect(rings[0]).toBeGreaterThan(kcal.x + kcal.width - 1);
      expect(rings[1]).toBeGreaterThan(rings[0]);
      expect(rings[2]).toBeGreaterThan(rings[1]);
      const meal = page.getByRole('heading', { name: lt.meals.pusryciai, level: 2 });
      await meal.scrollIntoViewIfNeeded();
      await expect(meal).toBeVisible();
      await expect(page.getByLabel(`${lt.live.editEntry}: Avižų dribsniai`)).toBeVisible();
      const tiles = page.getByTestId('day-tiles');
      await tiles.scrollIntoViewIfNeeded();
      await expect(page.getByTestId('tile-water')).toBeVisible();
      await expect(page.getByTestId('tile-weight')).toBeVisible();
      expect((await tiles.boundingBox())!.y).toBeGreaterThan((await meal.boundingBox())!.y); // the tiles come after the meals
    });

    test('Diena: an empty day says so and has no sums', async ({ page }) => {
      await page.goto('/?busena=tuscia');
      await expect(page.getByText(lt.live.emptyDayTitle)).toBeVisible();
      await expect(page.getByTestId('meal-sums')).toHaveCount(0);
    });

    test('Įrašyti: search on top, one-line meal, one-line modes, at least 4 products without scrolling', async ({ page }) => {
      await page.goto('/irasyti');
      const search = (await page.getByLabel(lt.common.search).boundingBox())!;
      // below the "Uždaryti" row (44 px), nothing else above it
      const closeBox = (await page.getByRole('button', { name: lt.common.close }).boundingBox())!;
      expect(closeBox.y).toBeLessThan(search.y);
      expect(search.y).toBeLessThan(150); // the one sample-data note now sits above the screen, under the ribbon

      const meal = (await page.getByRole('button', { name: new RegExp(`^${lt.log.mealRow}: `) }).boundingBox())!;
      expect(meal.y).toBeGreaterThan(search.y);
      expect(meal.height).toBeLessThan(56);

      const ys: number[] = [];
      for (const label of Object.values(lt.log.tabs)) {
        const box = (await page.getByRole('tab', { name: label }).boundingBox())!;
        ys.push(box.y);
        expect(box.x + box.width).toBeLessThanOrEqual(360);
      }
      expect(Math.max(...ys) - Math.min(...ys), 'the four modes must share one line').toBeLessThan(2);

      const top = await tabBarTop(page);
      const adds = page.getByRole('button', { name: new RegExp(`^${lt.log.addAria}: `) });
      let visible = 0;
      for (let i = 0; i < (await adds.count()); i++) {
        const b = (await adds.nth(i).boundingBox())!;
        if (b.y + b.height <= top) visible += 1;
      }
      expect(visible, 'products fully visible without scrolling').toBeGreaterThanOrEqual(4);
    });

    test('Įrašyti: tapping the meal line opens the choices and picking folds them', async ({ page }) => {
      await page.goto('/irasyti?valgis=pietus');
      await expect(page.getByRole('button', { name: `${lt.log.mealRow}: ${lt.meals.pietus}` })).toBeVisible();
      await expect(page.getByRole('radio')).toHaveCount(0);
      await page.getByRole('button', { name: `${lt.log.mealRow}: ${lt.meals.pietus}` }).click();
      await page.getByRole('radio', { name: lt.meals.vakariene }).click();
      await expect(page.getByRole('button', { name: `${lt.log.mealRow}: ${lt.meals.vakariene}` })).toBeVisible();
      await expect(page.getByRole('radio')).toHaveCount(0);
    });
  });

  test.describe(`${scheme} theme: flows (shared sketch memory)`, () => {
    test.use({ colorScheme: scheme });

    test('logging in Įrašyti shows the entry on Diena at once, and "Atšaukti" removes it', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByLabel(`${lt.live.editEntry}: Kiaušinis virtas`)).toHaveCount(0);

      await openLog(page);
      await page.getByRole('button', { name: new RegExp(`^${lt.log.addAria}: Kiaušinis virtas`) }).click();
      await expect(page.getByText(/Įrašyta: Kiaušinis virtas/)).toBeVisible();

      await page.getByRole('tab', { name: lt.tabs.day }).click();
      await expect(page.getByLabel(`${lt.live.editEntry}: Kiaušinis virtas`)).toBeVisible();
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByLabel(`${lt.live.editEntry}: Kiaušinis virtas`)).toHaveCount(0);
    });

    test('an entry opens its editor in place; saving changes it, deleting offers "Atšaukti"', async ({ page }) => {
      await page.goto('/');
      await page.getByLabel(`${lt.live.editEntry}: Bananas`).click();
      await expect(page.getByLabel(lt.live.gramsLabel)).toHaveValue('120');
      await expect(page).toHaveURL(/\/$/); // no other screen: the editor opens under the entry

      await page.getByLabel(lt.live.gramsLabel).fill('150');
      await page.getByRole('button', { name: lt.live.save }).click();
      await expect(page.getByText(lt.live.saved)).toBeVisible();
      await expect(page.getByText(/^150\sg · 134\skcal$/)).toBeVisible();

      await page.getByLabel(`${lt.live.editEntry}: Bananas`).click();
      await page.getByRole('button', { name: lt.live.remove }).click();
      await expect(page.getByLabel(`${lt.live.editEntry}: Bananas`)).toHaveCount(0);
      await expect(page.getByText(/Ištrinta: Bananas/)).toBeVisible();
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByLabel(`${lt.live.editEntry}: Bananas`)).toBeVisible();
    });

    test('previous day: the day is in the address, "Šiandien" appears only there', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('button', { name: lt.day.today })).toHaveCount(0);
      await page.getByRole('button', { name: lt.day.prev }).click();
      await expect(page).toHaveURL(new RegExp(`diena=${yesterday}`));
      await expect(page.getByText(/Lašiša, kepta/).first()).toBeVisible();
      const todayButton = page.getByRole('button', { name: lt.day.today });
      await expect(todayButton).toBeVisible();
      await todayButton.click();
      await expect(page).not.toHaveURL(/diena=/);
      await expect(page.getByRole('button', { name: lt.day.today })).toHaveCount(0);
    });

    test('a past day opens from its address and can be filled like today', async ({ page }) => {
      await page.goto(`/?diena=${yesterday}`);
      await expect(page.getByRole('button', { name: lt.day.today })).toBeVisible();
      await page.getByRole('button', { name: `${lt.live.addToMeal}: ${lt.meals.uzkandziai}` }).click();

      await expect(page.getByTestId('day-banner')).toBeVisible();
      await expect(page.getByText(/^Įrašoma į: Vakar · /)).toBeVisible();
      await page.getByRole('button', { name: new RegExp(`^${lt.log.addAria}: Obuolys`) }).click();
      await expect(page.getByText(/Įrašyta: Obuolys, 180\sg → Užkandžiai/)).toBeVisible();

      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`diena=${yesterday}`));
      await expect(page.getByLabel(`${lt.live.editEntry}: Obuolys`)).toBeVisible();
      // …and today did not get it from the past day's log (today has its own Obuolys from the seed)
      await page.getByTestId('day-today').click();
      await expect(page.getByLabel(`${lt.live.editEntry}: Obuolys`)).toHaveCount(1);
    });

    test('product and entry screens show the day when it is not today, and nothing for today', async ({ page }) => {
      await page.goto('/produktas/obuolys');
      await expect(page.getByTestId('day-banner')).toHaveCount(0);
      await page.goto(`/produktas/obuolys?diena=${yesterday}`);
      await expect(page.getByTestId('day-banner')).toBeVisible();
      await expect(page.getByText(/Vakar · /)).toBeVisible();
      await page.getByRole('button', { name: /Įrašyti į dieną/ }).click();
      await expect(page.getByText(/Įrašyta: Obuolys/)).toBeVisible();
    });

    test('copy takes the day before the one shown, shows what will be added, and "Atšaukti" removes the copy', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: lt.copy.asDayAria(dateTiny(yesterday), lt.meals.vakariene.toLowerCase()) }).click();
      await expect(page.getByLabel(`${lt.live.editEntry}: Lašiša, kepta`)).toHaveCount(0); // nothing is written before "Pridėti"
      await page.getByRole('button', { name: new RegExp(`^${lt.copy.confirm(3, 'įrašai')}`) }).click();
      await expect(page.getByText(/Nukopijuota/)).toBeVisible();
      await expect(page.getByLabel(`${lt.live.editEntry}: Lašiša, kepta`)).toBeVisible();
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByLabel(`${lt.live.editEntry}: Lašiša, kepta`)).toHaveCount(0);
    });
  });
}
