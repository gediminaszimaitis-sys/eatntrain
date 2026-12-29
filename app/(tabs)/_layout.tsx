import { Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { store } from '@/mock/store';
import { TABS } from '@/navigation/tabs';
import { TAB_BAR_HEIGHT } from '@/theme/layout';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

export default function TabsLayout() {
  const t0 = useTokens();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t0.color.primary,
        tabBarInactiveTintColor: t0.color.textMuted,
        // Tall enough for icon pill + 12 px label; the bottom inset keeps it clear of the home indicator.
        tabBarStyle: {
          backgroundColor: t0.color.surface,
          borderTopColor: t0.color.line,
          height: TAB_BAR_HEIGHT + insets.bottom,
          paddingTop: SPACE.sm,
          paddingBottom: SPACE.sm + insets.bottom,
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
            // Active tab: soft pill behind it + bold label (not colour alone).
            tabBarIcon: ({ focused, color }) => (
              <View style={[styles.pill, focused && { backgroundColor: t0.color.accentSoft }]}>
                <Icon name={t.icon} size={22} color={color as string} />
              </View>
            ),
            tabBarLabel: ({ focused, color }) => (
              <Text
                variant={focused ? 'tabStrong' : 'tab'}
                numberOfLines={1}
                // the variant's line height leaves room for descenders (ę, į, y, ų) so the bottom of the letters is not cut.
                style={{ flexShrink: 0, color: color as string }}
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
