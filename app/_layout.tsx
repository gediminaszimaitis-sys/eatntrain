import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        {/* Product screen sits above the tabs: no bottom bar. */}
        <Stack.Screen name="produktas/[id]" />
      </Stack>
    </SafeAreaProvider>
  );
}
