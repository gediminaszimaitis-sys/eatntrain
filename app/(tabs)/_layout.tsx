import { Tabs } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { store } from '@/mock/store';
import { LOG_ACTION, TABS, TABS_BEFORE_LOG } from '@/navigation/tabs';
import { MIN_TOUCH, TAB_BAR_HEIGHT } from '@/theme/layout';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

/** Round "+" in the middle of the bar. A button (not a tab): it has no selected state, so it is never shown as the active one. */
function PlusButton({ onPress }: { onPress?: (e: never) => void }) {
  const t = useTokens();
  return (
    <View style={styles.plusSlot}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={LOG_ACTION.title}
        testID="tab-plus"
        onPress={onPress as never}
        style={({ pressed }) => [
          styles.plus,
          { backgroundColor: t.color.primary, borderColor: t.color.surface, opacity: pressed ? 0.85 : 1 },
        ]}
      >
        <Icon name="irasyti" size={28} color={t.color.onPrimary} />
      </Pressable>
    </View>
  );
}

export default function TabsLayout() {
  const t0 = useTokens();
  const insets = useSafeAreaInsets();
  const renderTab = (t: (typeof TABS)[number]) => (
    <Tabs.Screen
      key={t.name}
      name={t.name}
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
  );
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
      // "Back" from the log screen returns to the tab it was opened from.
      backBehavior="history"
    >
      {TABS.slice(0, TABS_BEFORE_LOG).map(renderTab)}
      <Tabs.Screen
        name={LOG_ACTION.name}
        // Pressing "+" always starts from today and the meal for the time of day;
        // another day or meal is used only when arriving through a "+" button of a meal.
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            // Take over the default move: it would bring back the old link parameters.
            e.preventDefault();
            store.startNewLogVisit();
            navigation.navigate(LOG_ACTION.name, { valgis: undefined, diena: undefined });
          },
        })}
        options={{
          title: LOG_ACTION.title,
          // An action, not a tab: never selected, no label; a round button in the middle of the bar.
          tabBarButton: (props) => <PlusButton onPress={props.onPress} />,
        }}
      />
      {TABS.slice(TABS_BEFORE_LOG).map(renderTab)}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  plusSlot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  plus: { width: 56, height: 56, borderRadius: 28, borderWidth: 3, alignItems: 'center', justifyContent: 'center', minWidth: MIN_TOUCH, minHeight: MIN_TOUCH },
  pill: { width: 52, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
