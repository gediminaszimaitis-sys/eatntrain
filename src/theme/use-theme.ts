import { useColorScheme } from 'react-native';

import { palettes, type Palette, type ThemeName } from './colors';

export function useTheme(): { name: ThemeName; colors: Palette } {
  const name: ThemeName = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { name, colors: palettes[name] };
}
