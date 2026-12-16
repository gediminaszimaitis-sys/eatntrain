import { Stack, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { StoreSnackbar } from '@/features/eat/store-snackbar';
import { PINNED_FOOTER_HEIGHT, SPACING, TAB_BAR_HEIGHT } from '@/theme/layout';

/** One confirmation bar for the whole app, lifted above the tab bar or the product screen's pinned button. */
function Confirmation() {
  const insets = useSafeAreaInsets();
  const onProduct = useSegments()[0] === 'produktas';
  const base = (onProduct ? PINNED_FOOTER_HEIGHT : TAB_BAR_HEIGHT) + insets.bottom;
  return <StoreSnackbar bottom={base + SPACING.sm} />;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <View style={styles.root}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          {/* Product screen sits above the tabs: no bottom bar. */}
          <Stack.Screen name="produktas/[id]" />
        </Stack>
        <Confirmation />
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
