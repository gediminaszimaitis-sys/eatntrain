import { LEGACY_VARIANTS, variantOf } from '@/components/text';
import { MIN_FONT } from '@/theme/layout';
import { MIN_TEXT, TYPE } from '@/theme/typography';

it('has no text variant smaller than 12 px', () => {
  for (const v of Object.values(TYPE)) expect(v.size).toBeGreaterThanOrEqual(MIN_FONT);
  expect(MIN_TEXT).toBe(MIN_FONT);
});

it('the old variant names map onto steps of the new scale', () => {
  for (const old of Object.keys(LEGACY_VARIANTS) as (keyof typeof LEGACY_VARIANTS)[]) expect(TYPE[variantOf(old)]).toBeDefined();
  expect(variantOf('h2')).toBe('h2');
});
