// Day swiping (UI.2): decides from where a finger touched down and where it was lifted whether it was a swipe between days.
// Pure code (no React, no screen). The caller decides whether the day may change (never beyond today) and whether swiping is allowed now.

export type Point = { x: number; y: number };
export type SwipeDirection = 'prev' | 'next';

/** A touch that starts this close (px) to the left or right edge of the window is not ours: Safari's "back" gesture lives there. */
export const SWIPE_EDGE = 24;
/** The finger must travel at least this far (px) sideways. */
export const SWIPE_MIN_DX = 60;
/** ...and it must go more than this many times further sideways than up or down (otherwise it is a vertical scroll). */
export const SWIPE_RATIO = 1.5;

/**
 * Swipe right (finger moves to the right) = the day before ('prev'); swipe left = the day after ('next'); anything else = null.
 * Not a swipe: it started within SWIPE_EDGE px of either edge, moved less than SWIPE_MIN_DX sideways, or was not mostly horizontal.
 */
export function swipeDirection(start: Point, end: Point, viewportWidth: number): SwipeDirection | null {
  if (start.x < SWIPE_EDGE || start.x > viewportWidth - SWIPE_EDGE) return null;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < SWIPE_MIN_DX) return null;
  if (Math.abs(dx) <= SWIPE_RATIO * Math.abs(dy)) return null;
  return dx > 0 ? 'prev' : 'next';
}
