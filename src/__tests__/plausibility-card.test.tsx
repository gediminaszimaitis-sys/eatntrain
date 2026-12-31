import { render, screen } from '@testing-library/react-native';

import { toReferenceFood, type ReferenceFood } from '@/domain/reference-food';
import { PlausibilityCard, foodWarnings } from '@/features/foods/plausibility-card';
import { lt } from '@/i18n/lt';

const usda = (o: Record<string, unknown> = {}): ReferenceFood =>
  toReferenceFood({
    id: 'x', source: 'usda', name: 'Bandymas', kcal_per100: '99.0', protein_g_per100: '24.000', fat_g_per100: '0.300', carbs_g_per100: null, fiber_g_per100: null,
    sugar_g_per100: null, sat_fat_g_per100: '0.100', salt_g_per100: null, note: null, doubtful: false, source_version: 'test', ...o,
  } as never);

describe('PlausibilityCard (the same card for every source)', () => {
  it('a normal product shows nothing', async () => {
    await render(<PlausibilityCard food={usda()} />);
    expect(screen.queryByText(lt.own.warn.title)).toBeNull();
  });
  it('saturates over fat: titled with an alert, says so in words and that nothing was changed', async () => {
    await render(<PlausibilityCard food={usda({ sat_fat_g_per100: '2.000' })} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText(lt.own.warn.title)).toBeTruthy();
    expect(screen.getByText(lt.own.warn.sat)).toBeTruthy();
    expect(screen.getByText(lt.product.warnHint)).toBeTruthy();
  });
  it('protein + fat + carbohydrate over 100 shows the sum with the unit', async () => {
    await render(<PlausibilityCard food={usda({ kcal_per100: '900', protein_g_per100: '50', fat_g_per100: '40', carbs_g_per100: '40', sat_fat_g_per100: null })} />);
    expect(screen.getByText(lt.own.warn.macros('130', 'g'))).toBeTruthy();
  });
  it('a drink says ml', async () => {
    const drink = { ...usda({ kcal_per100: '500', protein_g_per100: '40', fat_g_per100: '30', carbs_g_per100: '36', sat_fat_g_per100: null }), basis: 'ml' as const };
    await render(<PlausibilityCard food={drink} />);
    expect(screen.getByText(lt.own.warn.macros('106', 'ml'))).toBeTruthy();
  });
  it('unknown values never warn and the numbers are not changed by the check', () => {
    const f = usda({ fat_g_per100: null, sat_fat_g_per100: '5.000' });
    const before = JSON.stringify(f);
    expect(foodWarnings(f)).toEqual([]);
    expect(JSON.stringify(f)).toBe(before);
  });
});
