/**
 * Sketch-only switches (task 0.2). They let the owner force a screen state or
 * scenario with a URL parameter. They do nothing unless the app was built with
 * EXPO_PUBLIC_ESKIZAI=1, so a published build ignores them.
 */
export const SKETCH_ENABLED = process.env.EXPO_PUBLIC_ESKIZAI === '1';

export type SketchState = 'loading' | 'error' | 'empty';
export type SketchScenario = 'over';

type Params = { busena?: string | string[]; scenarijus?: string | string[] };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const STATES: Record<string, SketchState> = { krauna: 'loading', klaida: 'error', tuscia: 'empty' };
const SCENARIOS: Record<string, SketchScenario> = { virsyta: 'over' };

export function parseSketchParams(
  params: Params,
  enabled: boolean,
): { state?: SketchState; scenario?: SketchScenario } {
  if (!enabled) return {};
  const state = STATES[first(params.busena) ?? ''];
  const scenario = SCENARIOS[first(params.scenarijus) ?? ''];
  return { state, scenario };
}
