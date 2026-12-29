import { ICON_NAMES } from '@/components/icon';
import { lt } from '@/i18n/lt';
import { TABS } from '@/navigation/tabs';

describe('bottom tabs', () => {
  it('use the agreed names in order', () => {
    expect(TABS.map((t) => t.title)).toEqual(['Diena', 'Įrašyti', 'Produktai', 'Pokytis', 'Profilis']);
    expect(TABS.map((t) => t.title)).toEqual(Object.values(lt.tabs));
  });
  it('each tab has its own icon from our icon set', () => {
    for (const t of TABS) expect(ICON_NAMES).toContain(t.icon);
    expect(new Set(TABS.map((t) => t.icon)).size).toBe(TABS.length);
  });
});
