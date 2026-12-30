import { expect, test, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { openLog, vilniusDay } from './helpers';

const yesterday = vilniusDay(1);
const tabBarTop = async (page: Page) =>
  (await page.getByRole('tab', { name: lt.tabs.day }).boundingBox())!.y;

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} theme: layout`, () => {
    test.use({ colorScheme: scheme });

    test('Diena: ONE card with the kcal ring (140 px) and the B / R / A bars; the meals follow, the first entry is reachable', async ({ page }) => {
      await page.goto('/');
      const ring = (await page.getByTestId('day-kcal-ring').boundingBox())!;
      expect(ring.width).toBeGreaterThan(130);
      const ringBox = (await page.getByRole('progressbar', { name: /iš .* kcal/ }).boundingBox())!;
      expect(Math.round(ringBox.width)).toBe(140);
      // the three macro bars (protein, fat, carbs) are below the ring, one under another
      const rows: number[] = [];
      for (const w of [lt.day.protein, lt.day.fat, lt.day.carbs]) rows.push((await page.getByRole('progressbar', { name: new RegExp(`^${w} `) }).boundingBox())!.y);
      expect(rows[0]).toBeGreaterThan(ringBox.y + ringBox.height - 1);
      expect(rows[1]).toBeGreaterThan(rows[0]);
      expect(rows[2]).toBeGreaterThan(rows[1]);
      const unverified = page.getByText(/^Nepatikrinta: .*kcal$/);
      await unverified.scrollIntoViewIfNeeded();
      await expect(unverified).toBeVisible();
      expect((await unverified.boundingBox())!.height).toBeLessThan(30); // one line
      const meal = page.getByRole('heading', { name: lt.meals.pusryciai, level: 2 });
      await meal.scrollIntoViewIfNeeded();
      await expect(meal).toBeVisible();
      await expect(page.getByLabel(`${lt.day.entryOpen}: Avižų dribsniai`)).toBeVisible();
    });

    test('Diena: no "all verified" on an empty day', async ({ page }) => {
      await page.goto('/?busena=tuscia');
      await expect(page.getByText(lt.day.emptyTitle)).toBeVisible();
      await expect(page.getByText(lt.day.allVerified)).toHaveCount(0);
    });

    test('Įrašyti: search on top, one-line meal, one-line modes, at least 4 products without scrolling', async ({ page }) => {
      await page.goto('/irasyti');
      const search = (await page.getByLabel(lt.common.search).boundingBox())!;
      // below the "Uždaryti" row (44 px), nothing else above it
      const closeBox = (await page.getByRole('button', { name: lt.common.close }).boundingBox())!;
      expect(closeBox.y).toBeLessThan(search.y);
      expect(search.y).toBeLessThan(120);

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
      await expect(page.getByLabel(`${lt.day.entryOpen}: Kiaušinis virtas`)).toHaveCount(0);

      await openLog(page);
      await page.getByRole('button', { name: new RegExp(`^${lt.log.addAria}: Kiaušinis virtas`) }).click();
      await expect(page.getByText(/Įrašyta: Kiaušinis virtas/)).toBeVisible();

      await page.getByRole('tab', { name: lt.tabs.day }).click();
      await expect(page.getByLabel(`${lt.day.entryOpen}: Kiaušinis virtas`)).toBeVisible();
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByLabel(`${lt.day.entryOpen}: Kiaušinis virtas`)).toHaveCount(0);
    });

    test('an entry opens in edit mode; saving changes it, deleting offers "Atšaukti"', async ({ page }) => {
      await page.goto('/');
      await page.getByLabel(`${lt.day.entryOpen}: Bananas`).click();
      await expect(page.getByRole('heading', { name: 'Bananas', level: 1 })).toBeVisible();
      await expect(page.getByText(lt.product.editing).first()).toBeVisible();
      await expect(page.getByLabel(lt.product.grams)).toHaveValue('120');
      await expect(page.getByRole('tab')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Įrašyti į dieną/ })).toHaveCount(0);

      await page.getByLabel(lt.product.grams).fill('150');
      await page.getByRole('button', { name: new RegExp(lt.product.save) }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      await expect(page.getByText(/^150\sg · 134\skcal$/)).toBeVisible();

      await page.getByLabel(`${lt.day.entryOpen}: Bananas`).click();
      await page.getByRole('button', { name: new RegExp(lt.product.remove) }).click();
      await expect(page.getByRole('heading', { name: lt.day.title, level: 1 })).toBeVisible();
      await expect(page.getByLabel(`${lt.day.entryOpen}: Bananas`)).toHaveCount(0);
      await expect(page.getByText(/Ištrinta: Bananas/)).toBeVisible();
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByLabel(`${lt.day.entryOpen}: Bananas`)).toBeVisible();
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
      await page.getByRole('button', { name: `${lt.day.addTo}: ${lt.meals.uzkandziai}` }).click();

      await expect(page.getByTestId('day-banner')).toBeVisible();
      await expect(page.getByText(/^Įrašoma į: Vakar · /)).toBeVisible();
      await page.getByRole('button', { name: new RegExp(`^${lt.log.addAria}: Obuolys`) }).click();
      await expect(page.getByText(/Įrašyta: Obuolys, 180\sg → Užkandžiai/)).toBeVisible();

      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`diena=${yesterday}`));
      await expect(page.getByLabel(`${lt.day.entryOpen}: Obuolys`)).toBeVisible();
      // …and today did not get it from the past day's log (today has its own Obuolys from the seed)
      await page.getByRole('button', { name: lt.day.today }).click();
      await expect(page.getByLabel(`${lt.day.entryOpen}: Obuolys`)).toHaveCount(1);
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

    test('copy takes the day before the one shown', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: lt.day.copyYesterday }).click();
      await expect(page.getByText(/Nukopijuota/)).toBeVisible();
      await expect(page.getByLabel(`${lt.day.entryOpen}: Lašiša, kepta`)).toBeVisible();
      await page.getByRole('button', { name: lt.common.cancel }).click();
      await expect(page.getByLabel(`${lt.day.entryOpen}: Lašiša, kepta`)).toHaveCount(0);
    });
  });
}
