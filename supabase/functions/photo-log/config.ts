// Settings of the function, read from the environment (Supabase "secrets" / function settings). No secret is in the code.
export type Config = {
  /** The web addresses allowed to call the function (exact match), e.g. https://eatntrain.ntx-crm.workers.dev */
  allowedOrigins: string[];
  model: string;
  effort: 'low' | 'medium' | 'high';
  dayLimit: number;
  monthLimit: number;
  /** Largest request body, in bytes (the photo is sent as base64 text). */
  maxBodyBytes: number;
  /** The AI call is stopped after this long. */
  aiTimeoutMs: number;
  /** How long the structured answer is kept, hours. */
  keepHours: number;
  hasKey: boolean;
};

/** Our own web address (public). Can be replaced by the function setting ALLOWED_ORIGINS (comma separated). */
export const DEFAULT_ORIGIN = 'https://eatntrain.ntx-crm.workers.dev';

const int = (v: string | undefined, d: number, min: number, max: number): number => {
  const n = v === undefined || v.trim() === '' ? d : Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : d;
};

export function readConfig(env: (name: string) => string | undefined): Config {
  const effort = env('AI_EFFORT');
  return {
    allowedOrigins: (env('ALLOWED_ORIGINS') ?? DEFAULT_ORIGIN).split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
    model: env('AI_MODEL')?.trim() || 'claude-sonnet-5-5',
    effort: effort === 'low' || effort === 'medium' || effort === 'high' ? effort : 'medium',
    dayLimit: int(env('AI_DAY_LIMIT'), 30, 1, 500),
    monthLimit: int(env('AI_MONTH_LIMIT'), 300, 1, 5000),
    maxBodyBytes: int(env('AI_MAX_BODY_BYTES'), 2_500_000, 100_000, 6_000_000),
    aiTimeoutMs: 60_000,
    keepHours: 24,
    hasKey: !!env('ANTHROPIC_API_KEY')?.trim(),
  };
}
