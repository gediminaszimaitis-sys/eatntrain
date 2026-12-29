import { useEffect, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { lt } from '@/i18n/lt';
import { RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { IconButton } from '../button';
import { Text } from '../text';

type Props = { visible: boolean; onClose: () => void; title: string; children: ReactNode };

/**
 * A sheet from the bottom: grab handle, a ✕ in the corner, the dark backdrop and the Escape key / back button close it.
 * The content scrolls and lifts above the on-screen keyboard.
 */
export function BottomSheet({ visible, onClose, title, children }: Props) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  // The browser's Modal does not react to Escape by itself (the phone's back button does, through onRequestClose).
  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, onClose]);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill} testID="sheet-keyboard-area">
        <Pressable accessibilityRole="button" accessibilityLabel={lt.ui.closeSheet} onPress={onClose} style={[StyleSheet.absoluteFill, styles.backdrop, { backgroundColor: t.color.ink }]} testID="sheet-backdrop" />
        <View
          role="dialog"
          aria-modal
          aria-label={title}
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: t.color.surface, borderColor: t.color.line, paddingBottom: SPACE.lg + insets.bottom }]}
        >
          <View style={[styles.handle, { backgroundColor: t.color.lineStrong }]} />
          <View style={styles.header}>
            <Text variant="h2" role="heading" aria-level={2} style={styles.title}>
              {title}
            </Text>
            <IconButton variant="plain" icon="uzdaryti" label={lt.common.close} onPress={onClose} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { opacity: 0.55 },
  sheet: {
    maxHeight: '90%',
    borderTopLeftRadius: RADII.sheetTop,
    borderTopRightRadius: RADII.sheetTop,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.sm,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: SPACE.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.sm },
  title: { flex: 1 },
  body: { gap: SPACE.md, paddingTop: SPACE.sm },
});
