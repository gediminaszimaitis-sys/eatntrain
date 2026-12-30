import { useRef, type ReactNode } from 'react';
import { Platform, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';

import { swipeDirection, type SwipeDirection } from '@/domain/swipe';

type Props = {
  /** False while an input, a sheet or a panel is open: then a swipe does nothing. */
  enabled: boolean;
  onSwipe: (direction: SwipeDirection) => void;
  children: ReactNode;
};

const point = (e: GestureResponderEvent, ended: boolean) => {
  const t = (ended ? e.nativeEvent.changedTouches : e.nativeEvent.touches)?.[0];
  return t ? { x: t.pageX, y: t.pageY } : null;
};

/** A touch that begins on a text field, a select or a slider is that control's own (selecting text, moving a slider), never a day swipe. */
function startsInControl(e: GestureResponderEvent): boolean {
  if (Platform.OS !== 'web') return false;
  const el = e.target as unknown as { closest?: (s: string) => unknown } | null;
  return !!el?.closest?.('input,textarea,select,[contenteditable="true"],[role="slider"]');
}

/**
 * Wraps a whole screen: a finger that goes down and comes up again with a mostly horizontal travel calls `onSwipe` (see swipeDirection).
 * Plain touch events, so vertical scrolling and taps are untouched; on the web `touch-action: pan-y` keeps the browser's own sideways
 * gestures out of the way. A multi-finger touch (pinch) is never a swipe.
 */
export function SwipeSurface({ enabled, onSwipe, children }: Props) {
  const { width } = useWindowDimensions();
  // kept in a ref: the screen may redraw between the finger going down and coming up
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const onStart = (e: GestureResponderEvent) => {
    const many = (e.nativeEvent.touches?.length ?? 1) > 1;
    startRef.current = enabled && !many && !startsInControl(e) ? point(e, false) : null;
  };
  const onEnd = (e: GestureResponderEvent) => {
    const from = startRef.current;
    startRef.current = null;
    if (!enabled || !from || (e.nativeEvent.touches?.length ?? 0) > 0) return;
    const to = point(e, true);
    const dir = to ? swipeDirection(from, to, width) : null;
    if (dir) onSwipe(dir);
  };
  return (
    <View
      style={[{ flex: 1 }, Platform.OS === 'web' ? ({ touchAction: 'pan-y' } as object) : null]}
      onTouchStart={onStart}
      onTouchEnd={onEnd}
      onTouchCancel={() => {
        startRef.current = null;
      }}
      testID="swipe-surface"
    >
      {children}
    </View>
  );
}
