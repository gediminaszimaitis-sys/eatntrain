import { act, render, renderHook, screen } from '@testing-library/react-native';

import { lt } from '@/i18n/lt';
import { GIVE_UP_AFTER_MS, SLOW_AFTER_MS, nextFontPhase, type FontPhase } from '@/theme/fonts';
import { useFontGate } from '@/theme/use-font-gate';

const mockUseFonts = jest.fn();
jest.mock('expo-font', () => ({ useFonts: (...a: unknown[]) => mockUseFonts(...a) }));

describe('nextFontPhase (the loading steps)', () => {
  it('waits, then shows the loading note, then gives up; loaded or an error end it at once', () => {
    expect(nextFontPhase('loading', 'slow')).toBe('slow');
    expect(nextFontPhase('slow', 'timeout')).toBe('fallback');
    expect(nextFontPhase('loading', 'timeout')).toBe('fallback');
    expect(nextFontPhase('loading', 'loaded')).toBe('ready');
    expect(nextFontPhase('slow', 'loaded')).toBe('ready');
    expect(nextFontPhase('loading', 'error')).toBe('fallback');
  });
  it('ready and fallback are final: a late event changes nothing', () => {
    for (const phase of ['ready', 'fallback'] as FontPhase[]) {
      for (const ev of ['loaded', 'error', 'slow', 'timeout'] as const) expect(nextFontPhase(phase, ev)).toBe(phase);
    }
  });
  it('the thresholds are 1.5 s and 4 s', () => {
    expect(SLOW_AFTER_MS).toBe(1500);
    expect(GIVE_UP_AFTER_MS).toBe(4000);
  });
});

describe('useFontGate with timers we control', () => {
  function timers() {
    const pending: { fn: () => void; ms: number; id: number; live: boolean }[] = [];
    return {
      pending,
      set: (fn: () => void, ms: number) => {
        pending.push({ fn, ms, id: pending.length, live: true });
        return pending.length - 1;
      },
      clear: (id: unknown) => {
        pending[id as number].live = false;
      },
      fire: (ms: number) => pending.filter((p) => p.live && p.ms === ms).forEach((p) => p.fn()),
    };
  }

  it('loading -> slow after 1.5 s -> fallback after 4 s when nothing arrives', async () => {
    mockUseFonts.mockReturnValue([false, null]);
    const tm = timers();
    const { result } = await renderHook(() => useFontGate(tm));
    expect(result.current).toBe('loading');
    await act(async () => tm.fire(SLOW_AFTER_MS));
    expect(result.current).toBe('slow');
    await act(async () => tm.fire(GIVE_UP_AFTER_MS));
    expect(result.current).toBe('fallback');
  });

  it('ready when the fonts load; the timers are cleared on leaving', async () => {
    mockUseFonts.mockReturnValue([true, null]);
    const tm = timers();
    const { result, unmount } = await renderHook(() => useFontGate(tm));
    expect(result.current).toBe('ready');
    await act(async () => tm.fire(GIVE_UP_AFTER_MS)); // too late: ignored
    expect(result.current).toBe('ready');
    await unmount();
    expect(tm.pending.every((p) => !p.live)).toBe(true);
  });

  it('a loading error means the fallback at once (the app still works)', async () => {
    mockUseFonts.mockReturnValue([false, new Error('x')]);
    const { result } = await renderHook(() => useFontGate(timers()));
    expect(result.current).toBe('fallback');
  });
});

describe('FontGate screen', () => {
  const { FontGate } = require('@/theme/font-gate') as typeof import('@/theme/font-gate');
  const { Text } = require('react-native') as typeof import('react-native');
  it('shows a plain background screen first, never the app before the fonts are in', async () => {
    mockUseFonts.mockReturnValue([false, null]);
    await render(
      <FontGate>
        <Text>app</Text>
      </FontGate>,
    );
    expect(screen.getByTestId('fonts-blank')).toBeTruthy();
    expect(screen.queryByText('app')).toBeNull();
  });
  it('after 1.5 s without fonts it shows a loading note, not a white screen', async () => {
    mockUseFonts.mockReturnValue([false, null]);
    jest.useFakeTimers();
    await render(
      <FontGate>
        <Text>app</Text>
      </FontGate>,
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(SLOW_AFTER_MS + 10);
    });
    expect(screen.getByTestId('fonts-slow')).toBeTruthy();
    expect(screen.getByText(lt.ui.fontsLoading)).toBeTruthy();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(GIVE_UP_AFTER_MS);
    });
    expect(screen.getByText('app')).toBeTruthy(); // gave up: the app runs with the system font
    jest.useRealTimers();
  });
  it('shows the app when the fonts are ready', async () => {
    mockUseFonts.mockReturnValue([true, null]);
    await render(
      <FontGate>
        <Text>app</Text>
      </FontGate>,
    );
    expect(screen.getByText('app')).toBeTruthy();
  });
});
