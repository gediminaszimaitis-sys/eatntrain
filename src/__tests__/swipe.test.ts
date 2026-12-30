import { SWIPE_EDGE, SWIPE_MIN_DX, swipeDirection } from '@/domain/swipe';

const W = 360;
const at = (x: number, y = 400) => ({ x, y });

describe('swipeDirection', () => {
  it('a finger moving right is "prev" (the day before), moving left is "next"', () => {
    expect(swipeDirection(at(100), at(220), W)).toBe('prev');
    expect(swipeDirection(at(260), at(120), W)).toBe('next');
  });
  it('a touch that starts at the left or right edge is ignored (Safari "back")', () => {
    expect(swipeDirection(at(SWIPE_EDGE - 1), at(200), W)).toBeNull();
    expect(swipeDirection(at(0), at(200), W)).toBeNull();
    expect(swipeDirection(at(W - SWIPE_EDGE + 1), at(100), W)).toBeNull();
    expect(swipeDirection(at(W - 1), at(100), W)).toBeNull();
    // exactly on the border counts as inside
    expect(swipeDirection(at(SWIPE_EDGE), at(SWIPE_EDGE + 100), W)).toBe('prev');
    expect(swipeDirection(at(W - SWIPE_EDGE), at(W - SWIPE_EDGE - 100), W)).toBe('next');
  });
  it('too short a travel is nothing (a tap, a wobble)', () => {
    expect(swipeDirection(at(100), at(100), W)).toBeNull();
    expect(swipeDirection(at(100), at(100 + SWIPE_MIN_DX - 1), W)).toBeNull();
    expect(swipeDirection(at(200), at(200 - SWIPE_MIN_DX + 1), W)).toBeNull();
    expect(swipeDirection(at(100), at(100 + SWIPE_MIN_DX), W)).toBe('prev');
    expect(swipeDirection(at(200), at(200 - SWIPE_MIN_DX), W)).toBe('next');
  });
  it('a mostly vertical move is a scroll, not a swipe', () => {
    expect(swipeDirection(at(100, 300), at(180, 450), W)).toBeNull(); // dx 80, dy 150
    expect(swipeDirection(at(100, 300), at(180, 340), W)).toBe('prev'); // dx 80, dy 40 (> 1.5x)
  });
  it('exactly 1.5 times is not enough: it must be more', () => {
    expect(swipeDirection(at(100, 300), at(190, 360), W)).toBeNull();
  });
});

describe('a swipe is the same in both directions', () => {
  it('up or down does not matter, only how sideways it is', () => {
    expect(swipeDirection(at(100, 400), at(220, 350), W)).toBe('prev');
    expect(swipeDirection(at(100, 400), at(220, 450), W)).toBe('prev');
    expect(swipeDirection(at(250, 400), at(130, 450), W)).toBe('next');
  });
});
