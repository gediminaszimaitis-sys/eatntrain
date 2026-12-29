import { createContext, useContext } from 'react';
import { useColorScheme } from 'react-native';

import type { ThemeName } from './colors';
import { tokens, type Tokens } from './tokens';

/** Only the design preview (/dizainas) sets this, to show the other theme without changing the phone's setting. */
export const ThemeOverrideContext = createContext<ThemeName | null>(null);

/** The tokens of the current theme: the preview's choice if there is one, else the phone's setting. */
export function useTokens(): Tokens {
  const override = useContext(ThemeOverrideContext);
  const scheme = useColorScheme();
  const name: ThemeName = override ?? (scheme === 'dark' ? 'dark' : 'light');
  return tokens[name];
}
