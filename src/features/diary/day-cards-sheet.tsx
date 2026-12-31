// "Tvarkyti korteles": a sheet with one row per optional Day card: show / hide and one step up / down (no dragging). The choice stays on this device.
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { isCardHidden, type DayCardId, type DayCards } from '@/domain/day-cards';
import { lt } from '@/i18n/lt';
import { MIN_TOUCH } from '@/theme/layout';
import { RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

type Props = {
  visible: boolean;
  onClose: () => void;
  cards: DayCards;
  onMove: (id: DayCardId, dir: 'up' | 'down') => void;
  onToggle: (id: DayCardId) => void;
  onReset: () => void;
};

export function DayCardsSheet({ visible, onClose, cards, onMove, onToggle, onReset }: Props) {
  const t = useTokens();
  const c = lt.dayCards;
  return (
    <BottomSheet visible={visible} onClose={onClose} title={c.title}>
      <Text variant="small" tone="textMuted">
        {c.hint}
      </Text>
      {cards.order.map((id, index) => {
        const name = c.names[id];
        const hidden = isCardHidden(cards, id);
        return (
          <View key={id} style={[styles.row, { borderColor: t.color.lineStrong, backgroundColor: t.color.surface }]} testID={`card-row-${id}`}>
            <Text variant="bodyStrong">{name}</Text>
            <View style={styles.controls}>
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel={name}
                accessibilityHint={c.toggleHint}
                accessibilityState={{ checked: !hidden }}
                aria-checked={!hidden}
                onPress={() => onToggle(id)}
                style={[styles.toggle, { borderColor: t.color.lineStrong, backgroundColor: hidden ? t.color.surface : t.color.accentSoft }]}
                testID={`card-toggle-${id}`}
              >
                <Icon name={hidden ? 'paslepta' : 'rodoma'} size={20} color={hidden ? t.color.textMuted : t.color.text} />
                <Text variant="label" tone={hidden ? 'textMuted' : 'text'}>
                  {hidden ? c.hiddenState : c.shown}
                </Text>
              </Pressable>
              <IconButton icon="aukstyn" label={c.up(name)} disabled={index === 0} onPress={() => onMove(id, 'up')} />
              <IconButton icon="zemyn" label={c.down(name)} disabled={index === cards.order.length - 1} onPress={() => onMove(id, 'down')} />
            </View>
          </View>
        );
      })}
      <Button label={c.reset} variant="secondary" icon="atnaujinti" onPress={onReset} fullWidth />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: { gap: SPACE.sm, padding: SPACE.sm, borderWidth: 1.5, borderRadius: RADII.button },
  controls: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  toggle: { flex: 1, minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACE.sm, borderWidth: 1.5, borderRadius: RADII.button, paddingHorizontal: SPACE.sm },
});
