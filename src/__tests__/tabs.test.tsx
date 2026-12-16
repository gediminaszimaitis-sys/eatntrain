import { Ionicons } from '@expo/vector-icons';

import { lt } from '@/i18n/lt';
import { TABS } from '@/navigation/tabs';

describe('bottom tabs', () => {
  it('use the agreed names in order', () => {
    expect(TABS.map((t) => t.title)).toEqual(['Diena', 'Įrašyti', 'Produktai', 'Pokytis', 'Profilis']);
    expect(TABS.map((t) => t.title)).toEqual(Object.values(lt.tabs));
  });
  it('show the active tab with a different (filled) icon, not by colour alone', () => {
    for (const t of TABS) {
      expect(t.iconFocused).not.toBe(t.icon);
      expect(t.icon.endsWith('-outline')).toBe(true);
      expect(t.iconFocused).toBe(t.icon.replace('-outline', ''));
    }
  });
  it('only use icons that exist', () => {
    for (const t of TABS) {
      expect(Ionicons.glyphMap[t.icon]).toBeDefined();
      expect(Ionicons.glyphMap[t.iconFocused]).toBeDefined();
    }
  });
});
