import { parseSketchParams } from '@/sketch/flags';

describe('sketch switches', () => {
  it('are ignored when the sketch flag is off (published build)', () => {
    expect(parseSketchParams({ busena: 'klaida', scenarijus: 'virsyta' }, false)).toEqual({});
  });
  it('force a state and a scenario when the flag is on', () => {
    expect(parseSketchParams({ busena: 'krauna' }, true).state).toBe('loading');
    expect(parseSketchParams({ busena: 'klaida' }, true).state).toBe('error');
    expect(parseSketchParams({ busena: 'tuscia' }, true).state).toBe('empty');
    expect(parseSketchParams({ scenarijus: 'virsyta' }, true).scenario).toBe('over');
  });
  it('ignore unknown values', () => {
    expect(parseSketchParams({ busena: 'x', scenarijus: 'y' }, true)).toEqual({ state: undefined, scenario: undefined });
  });
  it('are off by default in tests (flag comes from EXPO_PUBLIC_ESKIZAI)', () => {
    expect(process.env.EXPO_PUBLIC_ESKIZAI).not.toBe('1');
  });
});
