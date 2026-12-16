import { TEXT_VARIANTS } from '@/components/text';
import { MIN_FONT } from '@/theme/layout';

it('has no text variant smaller than 12 px', () => {
  for (const v of Object.values(TEXT_VARIANTS)) expect(v.fontSize).toBeGreaterThanOrEqual(MIN_FONT);
});
