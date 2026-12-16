import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';

import { lt } from '@/i18n/lt';
import { MIN_TOUCH } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

type IconName = keyof typeof Ionicons.glyphMap;

const tabs: { name: string; title: string; icon: IconName }[] = [
  { name: 'index', title: lt.tabs.day, icon: 'today-outline' },
  { name: 'registruoti', title: lt.tabs.log, icon: 'add-circle-outline' },
  { name: 'produktai', title: lt.tabs.foods, icon: 'nutrition-outline' },
  { name: 'tendencijos', title: lt.tabs.trends, icon: 'trending-up-outline' },
  { name: 'nustatymai', title: lt.tabs.settings, icon: 'settings-outline' },
];

export default function TabsLayout() {
  const { colors } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, minHeight: MIN_TOUCH + 20 },
        tabBarLabelStyle: { fontSize: 10 },
        tabBarItemStyle: { paddingHorizontal: 0 },
        tabBarLabelPosition: 'below-icon',
      }}
    >
      {tabs.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarIcon: ({ color, size }) => <Ionicons name={t.icon} size={size} color={color as string} />,
          }}
        />
      ))}
    </Tabs>
  );
}
