// REMOVE in UI.1 PR 2b (with colors.ts): the old way to read colours. Follows the same theme as useTokens() (including the /dizainas choice).
import { palettes, type Palette, type ThemeName } from './colors';
import { useTokens } from './theme-override';

export function useTheme(): { name: ThemeName; colors: Palette } {
  const name = useTokens().name;
  return { name, colors: palettes[name] };
}
