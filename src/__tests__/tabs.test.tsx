import { ICON_NAMES } from '@/components/icon';
import { lt } from '@/i18n/lt';
import { LOG_ACTION, TABS, TABS_BEFORE_LOG } from '@/navigation/tabs';

describe('bottom tabs', () => {
  it('use the agreed names in order', () => {
    expect(TABS.map((t) => t.title)).toEqual(['Diena', 'Produktai', 'Pokytis', 'Profilis']);
    expect(TABS.map((t) => t.title)).toEqual(Object.values(lt.tabs).filter((n) => n !== lt.tabs.newEntry));
  });
  it('each tab has its own icon from our icon set', () => {
    for (const t of TABS) expect(ICON_NAMES).toContain(t.icon);
    expect(new Set(TABS.map((t) => t.icon)).size).toBe(TABS.length);
  });
  it('has no "Įrašyti" tab; the centre "+" is a separate action between the 2nd and 3rd tab', () => {
    expect(TABS.map((t) => t.name)).not.toContain('irasyti');
    expect(LOG_ACTION).toMatchObject({ name: 'irasyti', title: 'Naujas įrašas' });
    expect(TABS_BEFORE_LOG).toBe(2);
    expect(ICON_NAMES).toContain(LOG_ACTION.icon);
  });
});
