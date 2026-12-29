import { expect, test, type Page } from '@playwright/test';

import { addDays } from '../src/domain/dates';
import { lt } from '../src/i18n/lt';
import { accountBehaviour, type MeasurementRow } from './fake-account-server';
import { diaryBehaviour, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOODS, FAKE_FOOD_ID } from './fake-foods';
import { fakeSupabase, foodsBehaviour, lookupBehaviour, photoBehaviour, signIn, type PhotoBehaviour } from './fake-supabase';
import { KNOWN_ISSUES, noTextOverflow, textContrastProblems, vilniusDay } from './helpers';

// UI.1 PR 2b: the REST of the screens with data at 360 px, light and dark: text never leaves its box and is readable (contrast).
// Made-up data: a ~60 character name, 1 234 g, 12 345 kcal, "Neaišku", errors, permission denied. Screenshots only when UI_SHOT_DIR is set.
test.use({ baseURL: 'http://localhost:8082' });

const SHOTS = process.env.UI_SHOT_DIR;
const TODAY = vilniusDay();
const LONG = 'Itin ilgas ekologiškas pilno grūdo avižinių dribsnių batonėlis su riešutais';
const CONSENT_KEY = 'eat.photo-consent.v2';
const U = 'aaaaaaaa-0000-4000-8000-000000000001';

// a reference product with a long name and a big energy value: 1 234 g of it are 12 340 kcal
const LONG_REF = FAKE_FOOD_ID(70);
FAKE_FOODS.push({ ...FAKE_FOODS[0], id: LONG_REF, name: LONG, kcal_per100: '1000.0', protein_g_per100: '40.000', fat_g_per100: '60.000', carbs_g_per100: '70.000', note: 'Tikslesnės vertės – jūsų produkto etiketėje. Ši pastaba yra labai ilga, kad patikrintume, ar ji telpa ekrane.', doubtful: true });

const ownFood = (n: number, name: string, over: Record<string, unknown> = {}) => ({
  id: `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`, user_id: 'u', name, brand: 'Labai ilgo gamintojo pavadinimas', barcode: '5901234123457', verification: 'unverified', value_origin: 'manual', form: null, label_checked_at: null,
  kcal_per100: '45.0', protein_g_per100: '2.500', fat_g_per100: null, carbs_g_per100: null, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, extra_nutrients: {}, deleted_at: null, ...over,
});

async function shot(page: Page, name: string, scheme: string) {
  if (!SHOTS) return;
  await page.setViewportSize({ width: 360, height: 740 });
  await page.waitForTimeout(250);
  const extra = await page.evaluate(() => {
    let max = 0;
    document.querySelectorAll<HTMLElement>('*').forEach((el) => {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) max = Math.max(max, el.scrollHeight - el.clientHeight);
    });
    return max;
  });
  if (extra > 0) await page.setViewportSize({ width: 360, height: 740 + extra + 8 });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${SHOTS}/${name}-${scheme}.png` });
  await page.setViewportSize({ width: 360, height: 740 });
}

async function start(page: Page, path: string, opts: { diary?: DiaryBehaviour; photo?: PhotoBehaviour; account?: ReturnType<typeof accountBehaviour>; consent?: boolean; lookup?: ReturnType<typeof lookupBehaviour> } = {}) {
  const diary = opts.diary ?? diaryBehaviour();
  const photo = opts.photo ?? photoBehaviour();
  if (opts.consent) await page.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, 'yes'); sessionStorage.setItem('seeded', '1'); } }, CONSENT_KEY);
  await fakeSupabase(page, foodsBehaviour(), diary, photo, opts.account, opts.lookup);
  await page.goto(path);
  await signIn(page);
  return { diary, photo };
}

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`UI.1 2b with data, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 360, height: 740 } });

    /** Text fits its box and is readable (>= 3 : 1) on this screen. */
    async function ok(page: Page, screen: string, name?: string) {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(150);
      const problems = await noTextOverflow(page, KNOWN_ISSUES[screen] ?? []);
      expect(problems, `text does not fit on ${screen} (${scheme}):\n${problems.join('\n')}`).toEqual([]);
      const unreadable = await textContrastProblems(page);
      expect(unreadable, `text is hard to read on ${screen} (${scheme}):\n${unreadable.join('\n')}`).toEqual([]);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide, `${screen} scrolls sideways`).toBeLessThanOrEqual(360);
      if (name) await shot(page, name, scheme);
    }

    test('KNOWN_ISSUES is empty', () => {
      expect(Object.values(KNOWN_ISSUES).flat()).toEqual([]);
    });

    test('Produkto kortelė: a ~60 character name, 1 234 g, 12 340 kcal, a long note', async ({ page }) => {
      await start(page, `/produktas/${LONG_REF}`);
      await expect(page.getByRole('heading', { name: LONG, level: 1 })).toBeVisible();
      await field(page, lt.live.gramsLabel).fill('1234').catch(() => undefined);
      await ok(page, 'produktas', 'produkto-kortele');
    });

    test('Produkto kortelė: own product with a long name and a barcode', async ({ page }) => {
      const diary = diaryBehaviour();
      const food = ownFood(1, LONG);
      diary.foods.push(food);
      await start(page, `/produktas/${food.id}`, { diary });
      await expect(page.getByRole('heading', { name: LONG, level: 1 })).toBeVisible();
      await ok(page, 'produktas-mano', 'produktas-mano');
    });

    test('Produkto kortelė: not found and no internet', async ({ page }) => {
      await start(page, '/produktas/00000000-0000-4000-8000-0000000000ff');
      await expect(page.getByText(lt.product.notFoundTitle)).toBeVisible();
      await ok(page, 'produktas-nerastas');
    });

    test('Nuotrauka: the chosen picture (preview) and the AI result with long names, 1 234 g and 12 345 kcal', async ({ page }) => {
      const base = { prepared: 'unknown', include_by_default: true, suggested_food_id: null, estimate: null, warning: null };
      const photo = photoBehaviour();
      photo.reply = {
        status: 200,
        body: {
          request_id: 'x', model: 'claude-test', dropped: 0,
          items: [
            { ...base, key: 'i1', name: LONG, grams: 1234, kind: 'food', match: 'matched', food_id: LONG_REF, candidates: [{ food_id: LONG_REF, name: LONG, state: 'paruoštas / virtas' }] },
            { ...base, key: 'i2', name: 'virti ryžiai su daržovėmis ir padažu', grams: 180, kind: 'food', prepared: 'cooked', match: 'choose', food_id: null, warning: 'state_mismatch', candidates: [{ food_id: FAKE_FOOD_ID(7), name: 'Ryžiai, sausi', state: 'žalias / sausas' }, { food_id: FAKE_FOOD_ID(8), name: 'Ryžiai, virti', state: 'paruoštas / virtas' }] },
            { ...base, key: 'i3', name: 'Namų gamybos padažas pagal močiutės receptą su prieskoniais', grams: 1234, kind: 'food', match: 'none', food_id: null, candidates: [], estimate: { kcal: 12345, protein_g: 1, fat_g: 10, carbs_g: 20 } },
            { ...base, key: 'i4', name: 'aliejus', grams: 10, kind: 'hidden_fat', include_by_default: false, match: 'matched', food_id: FAKE_FOOD_ID(9), candidates: [{ food_id: FAKE_FOOD_ID(9), name: 'Rapsų aliejus', state: '' }] },
          ],
        },
      };
      await start(page, '/foto', { photo, consent: true });
      const jpeg = await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 640; c.height = 480;
        const g = c.getContext('2d')!;
        g.fillStyle = '#c0803a'; g.fillRect(0, 0, 640, 480);
        g.fillStyle = '#2a6f3b'; g.fillRect(0, 0, 320, 120);
        return c.toDataURL('image/jpeg', 0.9).split(',')[1];
      });
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: lt.photo.gallery }).click()]);
      await chooser.setFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
      await expect(page.getByRole('button', { name: lt.photo.send })).toBeVisible();
      await ok(page, 'nuotrauka-perziura', 'nuotrauka-perziura');
      await page.getByRole('button', { name: lt.photo.send }).click();
      await expect(page.getByRole('heading', { name: lt.photo.reviewTitle })).toBeVisible();
      await ok(page, 'nuotrauka-rezultatas', 'nuotrauka-rezultatas');
    });

    test('Tekstas: the text review with long names, 1 234 g and 12 345 kcal', async ({ page }) => {
      const base = { prepared: 'unknown', include_by_default: true, suggested_food_id: null, estimate: null, warning: null };
      const photo = photoBehaviour();
      photo.reply = {
        status: 200,
        body: {
          request_id: 'x', model: 'claude-test', mode: 'text', today: TODAY, dropped: 0,
          items: [
            { ...base, key: 'i1', name: LONG, grams: 1234, kind: 'food', match: 'matched', food_id: LONG_REF, candidates: [{ food_id: LONG_REF, name: LONG, state: '' }], day: addDays(TODAY, -2), meal: 'pusryciai' },
            { ...base, key: 'i2', name: 'Namų gamybos padažas pagal močiutės receptą su prieskoniais', grams: 1234, kind: 'food', match: 'none', food_id: null, candidates: [], estimate: { kcal: 12345, protein_g: 12, fat_g: 20, carbs_g: 2 }, day: addDays(TODAY, -1), meal: 'vakariene' },
            { ...base, key: 'i3', name: 'virti ryžiai', grams: 150, kind: 'food', match: 'choose', food_id: null, candidates: [{ food_id: FAKE_FOOD_ID(7), name: 'Ryžiai, sausi', state: 'žalias / sausas' }, { food_id: FAKE_FOOD_ID(8), name: 'Ryžiai, virti', state: 'paruoštas / virtas' }], day: addDays(TODAY, -1), meal: 'pietus' },
          ],
        },
      };
      await start(page, '/tekstas', { photo, consent: true });
      await page.getByLabel(lt.text.label).fill('Užvakar pusryčiai: batonėlis, vakar vakarienei padažas, pietums ryžiai.');
      await ok(page, 'tekstas-forma', 'tekstas-forma');
      await page.getByRole('button', { name: lt.text.send }).click();
      await expect(page.getByRole('heading', { name: lt.text.reviewTitle })).toBeVisible();
      await ok(page, 'tekstas-perziura', 'tekstas-perziura');
    });

    test('Receptai: the editor and the list with a long name', async ({ page }) => {
      const { diary } = await start(page, '/receptas');
      const r = lt.recipes;
      await field(page, r.name).fill(LONG);
      await field(page, r.servings).fill('5');
      await page.getByRole('button', { name: r.addIngredient }).click();
      await field(page, lt.photo.searchLabel).fill('kiaus');
      await page.getByRole('button', { name: /Kiaušinis/ }).first().click();
      await field(page, r.ingredientGrams('Kiaušinis')).fill('1234');
      await page.getByRole('button', { name: r.addIngredient }).click();
      await field(page, lt.photo.searchLabel).fill('vištienos');
      await page.getByRole('button', { name: /Vištienos/ }).first().click();
      await field(page, r.ingredientGrams('Vištienos krūtinėlė, kepta orkaitėje')).fill('200');
      await ok(page, 'receptas-forma', 'receptas-forma');
      await page.getByRole('button', { name: r.save }).click();
      await expect(page.getByTestId('recipe-value-kcal')).toBeVisible();
      await ok(page, 'receptas-vertes', 'receptas-vertes');
      expect(diary.recipes).toHaveLength(1);
      await page.goto('/receptai');
      await expect(page.getByText(LONG).first()).toBeVisible();
      await ok(page, 'receptai-sarasas', 'receptai-sarasas');
    });

    test('Receptai: the empty list and a save that was refused', async ({ page }) => {
      const { diary } = await start(page, '/receptai');
      await expect(page.getByText(lt.recipes.emptyTitle)).toBeVisible();
      await ok(page, 'receptai-tuscia');
      await page.goto('/receptas');
      await field(page, lt.recipes.name).fill(LONG);
      await page.getByRole('button', { name: lt.recipes.addIngredient }).click();
      await field(page, lt.photo.searchLabel).fill('kiaus');
      await page.getByRole('button', { name: /Kiaušinis/ }).first().click();
      await field(page, lt.recipes.ingredientGrams('Kiaušinis')).fill('100');
      diary.refuseNextSave = 'product_not_found';
      await page.getByRole('button', { name: lt.recipes.save }).click();
      await expect(page.getByText(lt.recipes.saveRefused.product_not_found)).toBeVisible();
      await ok(page, 'receptas-klaida');
    });

    test('Mano produktas: the form with a long name, big values and problems', async ({ page }) => {
      await start(page, '/mano-produktas?nuo=ranka');
      await field(page, lt.own.name).fill(LONG);
      await field(page, lt.own.fields.kcal).fill('12345');
      await field(page, lt.own.fields.protein).fill('99');
      await field(page, lt.own.fields.fat).fill('99');
      await field(page, lt.own.fields.carbs).fill('99');
      await field(page, lt.own.fields.sugar).fill('200');
      await page.getByRole('button', { name: lt.own.save }).click();
      await ok(page, 'mano-forma', 'mano-forma');
    });

    test('Mano produktas: the two ways, and the label reader', async ({ page }) => {
      await start(page, '/mano-produktas');
      await expect(page.getByRole('button', { name: lt.own.pathLabel })).toBeVisible();
      await ok(page, 'mano-keliai', 'mano-keliai');
      await page.getByRole('button', { name: lt.own.pathLabel }).click();
      await expect(page.getByText(lt.photo.consentTitle)).toBeVisible();
      await ok(page, 'mano-etikete-sutikimas', 'mano-etikete-sutikimas');
    });

    test('Skenuoti: permission denied, a wrong code, no internet and "not found"', async ({ page }) => {
      await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
      });
      const lookup = lookupBehaviour();
      await start(page, '/skenuoti', { lookup });
      await expect(page.getByText(lt.scan.deniedTitle)).toBeVisible();
      await ok(page, 'skenuoti', 'skenuoti-neleista');
      const type = async (text: string) => {
        await field(page, lt.scan.manualLabel).fill(text);
        await page.getByRole('button', { name: lt.scan.manualButton }).click();
      };
      await type('5901234123458');
      await expect(page.getByText(lt.scan.problem.checkDigit)).toBeVisible();
      await ok(page, 'skenuoti', 'skenuoti-klaida');
      await type('5901234123457');
      await expect(page.getByText(lt.scan.notFoundAllTitle)).toBeVisible();
      await ok(page, 'skenuoti', 'skenuoti-nerasta');
    });

    test('Skenuoti: no internet while looking up and an in-store code', async ({ page }) => {
      await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('none', 'NotFoundError'));
      });
      const lookup = lookupBehaviour();
      lookup.reply = 'offline';
      await start(page, '/skenuoti', { lookup });
      await expect(page.getByText(lt.scan.unavailableTitle)).toBeVisible();
      await ok(page, 'skenuoti');
      await field(page, lt.scan.manualLabel).fill('5901234123457');
      await page.getByRole('button', { name: lt.scan.manualButton }).click();
      await expect(page.getByText(lt.scan.notFoundAllTitle).or(page.getByText(lt.scan.offlineTitle)).first()).toBeVisible();
      await ok(page, 'skenuoti', 'skenuoti-nera-rysio');
    });

    test('Pokytis with data: weighings, the suggestion of a new goal (A2) and the weekly review (A5)', async ({ page }) => {
      let seq = 0;
      const id = (prefix: string, n: number) => `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;
      const weights: MeasurementRow[] = [];
      const add = (day: string, kg: number) => {
        seq += 1;
        weights.push({ id: id('eeeeeeee', seq), kind: 'weight', amount: Math.round(kg * 1000), local_date: day, measured_at: `${day}T06:00:00.000Z`, client_id: id('ffffffff', seq), deleted_at: null });
      };
      const windowStart = addDays(TODAY, -28);
      for (let d = addDays(windowStart, -31); d < windowStart; d = addDays(d, 1)) add(d, 81);
      let prev = 81;
      for (let i = 0; i < 28; i += 1) {
        const t = 81 + ((80 - 81) * (i + 1)) / 28;
        add(addDays(windowStart, i), (t - 0.8 * prev) / 0.2);
        prev = t;
      }
      const diary = diaryBehaviour();
      for (let i = 0; i < 28; i += 1) {
        const day = addDays(TODAY, -28 + i);
        [767, 767, 766].forEach((kcal, k) => {
          seq += 1;
          diary.rows.push({ id: id('dddddddd', seq), client_id: id('cccccccc', seq), local_date: day, meal: 'pietus', grams: 100, reference_food_id: null, deleted_at: null, kcal: String(kcal), protein_g: null, name: k === 0 ? LONG : `Įrašas ${k}` } as never);
        });
      }
      const account = accountBehaviour({
        targets: [{ id: 'cccccccc-0000-4000-8000-000000000001', user_id: U, valid_from: addDays(TODAY, -20), kcal: 2000, protein_g: 160, fat_g: 55.6, carbs_g: 200, water_ml: 2400, reason: 'Apskaičiuota', source: 'auto', inputs: { weight_g: 81000 } }],
        profiles: [{ user_id: U, height_cm: 180, birth_year: 1990, sex: 'male', activity: 'light', goal: 'lose', goal_rate_pct: 0.5 }],
        measurements: weights,
      });
      await start(page, '/pokytis', { diary, account });
      await expect(page.getByRole('heading', { name: lt.trends.title, level: 1 })).toBeVisible();
      await expect(page.getByRole('heading', { name: lt.advisor.card.title })).toBeVisible();
      await ok(page, 'pokytis', 'pokytis-duomenys');
    });

    test('Profilis with every card (goals, calculator, water, export, health import, AI usage)', async ({ page }) => {
      const account = accountBehaviour({ profiles: [{ user_id: U, height_cm: 180, birth_year: 1990, sex: 'male', activity: 'light', goal: 'lose', goal_rate_pct: 0.5 }] });
      await start(page, '/profilis', { account });
      await expect(page.getByRole('heading', { name: lt.profile.title, level: 1 })).toBeVisible();
      await ok(page, 'profilis', 'profilis-kortos');
    });

    test('Įrašyti: the form of one product with a long name, and the log of a day (entry edit)', async ({ page }) => {
      const diary = diaryBehaviour();
      diary.rows.push({
        id: 'bbbbbbbb-0000-4000-8000-000000000001', client_id: 'dddddddd-0000-4000-8000-000000000001', batch_id: null, local_date: TODAY, meal: 'pusryciai', name: LONG, reference_food_id: LONG_REF, confidence: 'unclear', note: null, grams: 1234, basis: 'g', ml: null,
        portion_label: null, portion_count: null, method: 'manual', kcal: '12340', protein_g: '493', fat_g: '740', carbs_g: '864', fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null,
      } as never);
      await start(page, '/', { diary });
      await expect(page.getByText(LONG).first()).toBeVisible();
      await page.getByLabel(`${lt.live.editEntry}: ${LONG}`).click();
      await ok(page, 'iraso-taisymas', 'iraso-taisymas');
    });
  });
}
