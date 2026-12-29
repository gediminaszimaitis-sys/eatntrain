// The six font files (assets/fonts, SIL Open Font License) and the loading steps.
import { FONT } from './typography';

/** family name -> file (Metro needs literal require paths). */
export const FONT_ASSETS = {
  [FONT.heading]: require('../../assets/fonts/SpaceGrotesk_700Bold.ttf'),
  [FONT.body]: require('../../assets/fonts/Inter_400Regular.ttf'),
  [FONT.bodyMedium]: require('../../assets/fonts/Inter_500Medium.ttf'),
  [FONT.bodySemi]: require('../../assets/fonts/Inter_600SemiBold.ttf'),
  [FONT.bodyBold]: require('../../assets/fonts/Inter_700Bold.ttf'),
  [FONT.mono]: require('../../assets/fonts/JetBrainsMono_700Bold.ttf'),
} as const;

/** The same files by name, for tests that read them from disk. */
export const FONT_FILE_NAMES = {
  [FONT.heading]: 'SpaceGrotesk_700Bold.ttf',
  [FONT.body]: 'Inter_400Regular.ttf',
  [FONT.bodyMedium]: 'Inter_500Medium.ttf',
  [FONT.bodySemi]: 'Inter_600SemiBold.ttf',
  [FONT.bodyBold]: 'Inter_700Bold.ttf',
  [FONT.mono]: 'JetBrainsMono_700Bold.ttf',
} as const;

/**
 * What the screen shows while the fonts load, so nothing jumps and nothing is white:
 *   loading  (0 – 1.5 s)  a screen of the background colour only
 *   slow     (1.5 – 4 s)  a loading note
 *   ready                 the app, with the custom fonts
 *   fallback (after 4 s, or a loading error)  the app with the system font
 */
export type FontPhase = 'loading' | 'slow' | 'ready' | 'fallback';
export type FontEvent = 'loaded' | 'error' | 'slow' | 'timeout';

export const SLOW_AFTER_MS = 1500;
export const GIVE_UP_AFTER_MS = 4000;

export function nextFontPhase(phase: FontPhase, event: FontEvent): FontPhase {
  if (phase === 'ready' || phase === 'fallback') return phase; // final: a late event changes nothing
  if (event === 'loaded') return 'ready';
  if (event === 'error' || event === 'timeout') return 'fallback';
  return phase === 'loading' ? 'slow' : phase;
}
