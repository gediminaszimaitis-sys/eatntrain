import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { store } from '@/mock/store';
import { TABS } from '@/navigation/tabs';
import { MIN_FONT, TAB_BAR_HEIGHT } from '@/theme/layout';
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
          height: TAB_BAR_HEIGHT + insets.bottom,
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
          // Pressing "Įrašyti" in the bar always starts from today and the meal for the time of day;
          // another day or meal is used only when arriving through a "+" button.
          listeners={({ navigation }) => ({
            tabPress: (e) => {
              if (t.name !== 'irasyti') return;
              // Take over the default move: it would bring back the tab's old link parameters.
              e.preventDefault();
              store.startNewLogVisit();
              navigation.navigate(t.name, { valgis: undefined, diena: undefined });
            },
          })}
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
                // lineHeight leaves room for descenders (ę, į, y, ų) so the bottom of the letters is not cut.
                style={{ fontSize: MIN_FONT, lineHeight: 18, flexShrink: 0, fontWeight: focused ? '800' : '400', color: color as string }}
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
  pill: { width: 52, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
