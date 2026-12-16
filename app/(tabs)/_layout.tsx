import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { TABS } from '@/navigation/tabs';
import { MIN_FONT } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

export default function TabsLayout() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        // Tall enough for icon pill + 12 px label; the bottom inset keeps it clear of the home indicator.
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 64 + insets.bottom,
          paddingTop: 6,
          paddingBottom: 6 + insets.bottom,
        },
        tabBarItemStyle: { paddingHorizontal: 0 },
        tabBarLabelPosition: 'below-icon',
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            // Active tab: filled icon + soft pill behind it + bold label (not colour alone).
            tabBarIcon: ({ focused, color }) => (
              <View style={[styles.pill, focused && { backgroundColor: colors.primarySoft }]}>
                <Ionicons name={focused ? t.iconFocused : t.icon} size={22} color={color as string} />
              </View>
            ),
            tabBarLabel: ({ focused, color }) => (
              <Text
                numberOfLines={1}
                style={{ fontSize: MIN_FONT, fontWeight: focused ? '800' : '400', color: color as string }}
              >
                {t.title}
              </Text>
            ),
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  pill: { width: 52, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
});
