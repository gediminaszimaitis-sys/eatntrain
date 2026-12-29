import { Stack, useSegments } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { StatusBar } from 'expo-status-bar';
import { AppState, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP_MODE } from '@/config/app-mode';
import { RootGate } from '@/features/auth/root-gate';
import { EnvironmentRibbon } from '@/features/env/environment-ribbon';
import { store } from '@/mock/store';
import { StoreToast } from '@/features/eat/store-toast';
import { SPACE } from '@/theme/shapes';
import { PINNED_FOOTER_HEIGHT, TAB_BAR_HEIGHT } from '@/theme/layout';
import { FontGate } from '@/theme/font-gate';

/** One confirmation bar for the whole app, lifted above the tab bar or the product screen's pinned button. */
function Confirmation() {
  const insets = useSafeAreaInsets();
  const first = useSegments()[0];
  const onProduct = first === 'produktas' || first === 'foto' || first === 'tekstas' || first === 'mano-produktas' || first === 'receptai' || first === 'receptas';
  const base = (onProduct ? PINNED_FOOTER_HEIGHT : TAB_BAR_HEIGHT) + insets.bottom;
  return <StoreToast bottom={base + SPACE.sm} />;
}

/** After midnight (or a long time in the background) "today" must be re-read when the app is shown again. */
function useFreshToday() {
  useEffect(() => {
    store.refreshToday();
    const sub = AppState.addEventListener('change', () => store.refreshToday());
    return () => sub.remove();
  }, []);
}

/** The sketch build gets a ribbon on top; the screens below it no longer add the top inset again. */
function SketchFrame({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  if (APP_MODE.kind !== 'sketch') return <>{children}</>;
  return (
    <>
      <EnvironmentRibbon topInset={insets.top} />
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        <View style={styles.root}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </>
  );
}

export default function RootLayout() {
  useFreshToday();
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <FontGate>
      <View style={styles.root}>
        <SketchFrame>
          <RootGate mode={APP_MODE}>
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(tabs)" />
              {/* Product screen sits above the tabs: no bottom bar. */}
              <Stack.Screen name="produktas/[id]" />
              {/* "Fotografuoti" sits above the tabs too: no bottom bar, its own pinned button. */}
              <Stack.Screen name="foto" />
              {/* "Aprašyti tekstu": above the tabs too. */}
              <Stack.Screen name="tekstas" />
              {/* Own product form: no bottom bar either. */}
              <Stack.Screen name="mano-produktas" />
              {/* Recipes (list, add / change / log): above the tabs too. */}
              <Stack.Screen name="receptai" />
              <Stack.Screen name="receptas" />
              {/* Barcode scanner: above the tabs, camera needs the room. */}
              <Stack.Screen name="skenuoti" />
              {/* Design preview (style B): above the tabs, reachable from the bottom of Profilis. */}
              <Stack.Screen name="dizainas" />
            </Stack>
            <Confirmation />
          </RootGate>
        </SketchFrame>
      </View>
      </FontGate>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
