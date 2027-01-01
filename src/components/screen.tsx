import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Text } from './text';

type Props = {
  title: string;
  /** Read out instead of the title (e.g. a translated name together with its original). */
  titleLabel?: string;
  children: ReactNode;
  /** Shown above the title (e.g. a back button). */
  top?: ReactNode;
  /** Pinned to the bottom, above the home indicator when `bottomSafeArea` is set. */
  footer?: ReactNode;
  /** Floating layer (e.g. a Toast) drawn over the content. */
  overlay?: ReactNode;
  /** Keeps the h1 for screen readers but hides it visually (the active tab already names the screen). */
  hideTitle?: boolean;
  /** Set on screens without a tab bar so content stays clear of the bottom inset. */
  bottomSafeArea?: boolean;
};

export function Screen({ title, titleLabel, children, top, footer, overlay, hideTitle = false, bottomSafeArea = false }: Props) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="screen-root"
      style={[
        styles.root,
        {
          backgroundColor: t.color.bg,
          paddingTop: insets.top,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: footer ? SPACE.lg : bottomSafeArea ? SPACE.lg + insets.bottom : SPACE.lg },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {top}
        <Text variant="h1" role="heading" aria-level={1} {...(titleLabel ? { accessibilityLabel: titleLabel } : {})} style={hideTitle ? styles.hidden : undefined}>
          {title}
        </Text>
        {children}
      </ScrollView>
      {footer ? (
        <View
          testID="screen-footer"
          style={[
            styles.footer,
            {
              backgroundColor: t.color.surface,
              borderTopColor: t.color.line,
              paddingBottom: SPACE.sm + (bottomSafeArea ? insets.bottom : 0),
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
  content: { padding: SPACE.lg, gap: SPACE.lg },
  hidden: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  footer: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm, borderTopWidth: StyleSheet.hairlineWidth },
});
