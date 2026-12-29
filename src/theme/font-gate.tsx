import * as SplashScreen from 'expo-splash-screen';
import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { lt } from '@/i18n/lt';
import { CustomFontsContext, useFontGate } from './use-font-gate';
import { useTokens } from './theme-override';

// Keeps the phone's splash screen up while the fonts load (a no-op on the web).
SplashScreen.preventAutoHideAsync().catch(() => undefined);

/**
 * Holds the app back until the fonts are in, so the text does not jump when they arrive:
 * first a screen of the background colour, after 1.5 s a loading note, after 4 s the system font is used instead.
 */
export function FontGate({ children }: { children: ReactNode }) {
  const phase = useFontGate();
  const t = useTokens();
  const done = phase === 'ready' || phase === 'fallback';
  useEffect(() => {
    if (done) SplashScreen.hideAsync().catch(() => undefined);
  }, [done]);

  if (phase === 'loading') return <View testID="fonts-blank" style={[styles.fill, { backgroundColor: t.color.bg }]} />;
  if (phase === 'slow') {
    return (
      <View testID="fonts-slow" style={[styles.fill, styles.center, { backgroundColor: t.color.bg }]} accessibilityRole="progressbar" accessibilityLabel={lt.ui.fontsLoading}>
        <ActivityIndicator size="large" color={t.color.primary} />
        {/* system font on purpose: the custom ones are the thing that is still loading */}
        <Text style={{ color: t.color.text, fontSize: 16 }}>{lt.ui.fontsLoading}</Text>
      </View>
    );
  }
  return <CustomFontsContext.Provider value={phase === 'ready'}>{children}</CustomFontsContext.Provider>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 12 },
});
