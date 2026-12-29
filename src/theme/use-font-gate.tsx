import { useFonts } from 'expo-font';
import { createContext, useContext, useEffect, useReducer } from 'react';

import { FONT_ASSETS, GIVE_UP_AFTER_MS, SLOW_AFTER_MS, nextFontPhase, type FontPhase } from './fonts';

/** `true` when the custom fonts are in use; `false` after the fallback to the system font. */
export const CustomFontsContext = createContext(true);
export const useCustomFonts = (): boolean => useContext(CustomFontsContext);

type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void };
const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) };

/** Loads the fonts and tells in which phase the screen is. Timers can be replaced in tests. */
export function useFontGate(timers: Timers = realTimers, assets: Record<string, number> = FONT_ASSETS): FontPhase {
  const [loaded, error] = useFonts(assets);
  const [phase, dispatch] = useReducer(nextFontPhase, 'loading' as FontPhase);

  useEffect(() => {
    const slow = timers.set(() => dispatch('slow'), SLOW_AFTER_MS);
    const giveUp = timers.set(() => dispatch('timeout'), GIVE_UP_AFTER_MS);
    return () => {
      timers.clear(slow);
      timers.clear(giveUp);
    };
    // the timers object is constant for the life of the screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (loaded) dispatch('loaded');
  }, [loaded]);
  useEffect(() => {
    if (error) dispatch('error');
  }, [error]);

  return phase;
}
