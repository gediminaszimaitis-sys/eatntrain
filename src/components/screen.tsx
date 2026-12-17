import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SampleDataBanner } from '@/features/env/sample-data-banner';
import { SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { Text } from './text';

type Props = {
  title: string;
  children: ReactNode;
  /** Shown above the title (e.g. a back button). */
  top?: ReactNode;
  /** Pinned to the bottom, above the home indicator when `bottomSafeArea` is set. */
  footer?: ReactNode;
  /** Floating layer (e.g. a Snackbar) drawn over the content. */
  overlay?: ReactNode;
  /** Keeps the h1 for screen readers but hides it visually (the active tab already names the screen). */
  hideTitle?: boolean;
  /** The screen still shows fictional data: a permanent "Pavyzdiniai duomenys" note goes under the title. */
  sampleData?: boolean;
  /** Set on screens without a tab bar so content stays clear of the bottom inset. */
  bottomSafeArea?: boolean;
};

export function Screen({ title, children, top, footer, overlay, hideTitle = false, sampleData = false, bottomSafeArea = false }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="screen-root"
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: footer ? SPACING.md : bottomSafeArea ? SPACING.md + insets.bottom : SPACING.md },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {top}
        <Text variant="title" role="heading" aria-level={1} style={hideTitle ? styles.hidden : undefined}>
          {title}
        </Text>
        {sampleData ? <SampleDataBanner /> : null}
        {children}
      </ScrollView>
      {footer ? (
        <View
          testID="screen-footer"
          style={[
            styles.footer,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              paddingBottom: SPACING.sm + (bottomSafeArea ? insets.bottom : 0),
            },
          ]}
        >
          {footer}
        </View>
      ) : null}
      {overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: SPACING.md, gap: SPACING.md },
  hidden: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  footer: { paddingHorizontal: SPACING.md, paddingTop: SPACING.sm, borderTopWidth: StyleSheet.hairlineWidth },
});
