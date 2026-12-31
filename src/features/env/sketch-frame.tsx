import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { EnvironmentRibbon } from './environment-ribbon';
import { SampleDataBanner } from './sample-data-banner';

/**
 * The frame of the sketch build: the ribbon "BANDYMŲ APLINKA" and, right under it, the ONE note "Pavyzdiniai duomenys, ne tavo įrašai" for every screen
 * (so no screen repeats it, and tabs that stay mounted behind another screen cannot show it twice). The screens below no longer add the top inset again.
 */
export function SketchFrame({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const t = useTokens();
  return (
    <>
      <EnvironmentRibbon topInset={insets.top} />
      <View style={[styles.note, { backgroundColor: t.color.bg }]}>
        <SampleDataBanner />
      </View>
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        <View style={styles.root}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  note: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm, paddingBottom: SPACE.xs },
});
