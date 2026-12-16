import { lt } from '@/i18n/lt';

it('has no empty UI strings', () => {
  const walk = (v: unknown): string[] =>
    typeof v === 'string' ? [v] : Object.values(v as object).flatMap(walk);
  for (const s of walk(lt)) expect(s.trim().length).toBeGreaterThan(0);
});
