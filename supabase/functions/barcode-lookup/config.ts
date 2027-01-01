// Settings of the function, read from the environment (Supabase "secrets" / function settings). No secret is in the code.
export type Config = {
  /** The web addresses allowed to call the function (exact match), e.g. https://eatntrain.ntx-crm.workers.dev */
  allowedOrigins: string[];
  /** The contact for Open Food Facts' User-Agent (OFF_CONTACT). Empty = the function does not call Open Food Facts at all. */
  contact: string;
  /** Requests to Open Food Facts a minute for the whole app (Open Food Facts allows 15 for one address; never above 14). */
  globalPerMin: number;
  /** Requests to Open Food Facts a minute for one person. */
  userPerMin: number;
  /** The same person asking for the same code again within this many seconds is refused. */
  repeatSeconds: number;
  /** A stored product is used for this long before it is asked for again. */
  cacheDays: number;
  /** Open Food Facts is not waited for longer than this. */
  timeoutMs: number;
  /** Largest Open Food Facts answer that is read, in bytes. */
  maxReplyBytes: number;
  /** Largest request body, in bytes (it only holds a code). */
  maxBodyBytes: number;
  /** Name translation (Anthropic). True when ANTHROPIC_API_KEY is set; without it no name is translated, silently. */
  hasKey: boolean;
  /** Translations one person may have a day (own limit, apart from the photo limit; the money is in the shared monthly sum). */
  translateDayLimit: number;
  /** Translations one person may have in a month (AI_TRANSLATE_MONTH_LIMIT). */
  translateMonthLimit: number;
  /** The translation is not waited for longer than this, so scanning is not slowed. */
  translateTimeoutMs: number;
  /** The model that translates (fixed: the cheapest, see cost.ts). */
  translateModel: string;
  /** How long ai_usage keeps the saved answer of a translation (hours). */
  translateKeepHours: number;
};

export const DEFAULT_ORIGIN = 'https://eatntrain.ntx-crm.workers.dev';
/** The version in the User-Agent: AppName/Version (ContactEmail). */
export const APP_VERSION = '1.0';

const int = (v: string | undefined, d: number, min: number, max: number): number => {
  const n = v === undefined || v.trim() === '' ? d : Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : d;
};

/** An e-mail or an https address, short, no spaces, brackets or control characters (it goes into an HTTP header). Anything else = not set. */
export function cleanContact(raw: string | undefined): string {
  const v = (raw ?? '').trim();
  if (v === '' || v.length > 100) return '';
  if (/^[^\s<>()@,;"\\]+@[^\s<>()@,;"\\]+\.[^\s<>()@,;"\\]+$/.test(v)) return v;
  if (/^https:\/\/[^\s<>()"\\,;]+$/.test(v)) return v;
  return '';
}

export function readConfig(env: (name: string) => string | undefined): Config {
  return {
    allowedOrigins: (env('ALLOWED_ORIGINS') ?? DEFAULT_ORIGIN).split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
    contact: cleanContact(env('OFF_CONTACT')),
    globalPerMin: int(env('OFF_GLOBAL_PER_MIN'), 10, 1, 14),
    userPerMin: int(env('OFF_USER_PER_MIN'), 4, 1, 14),
    repeatSeconds: int(env('OFF_REPEAT_SECONDS'), 5, 0, 3600),
    cacheDays: 30,
    timeoutMs: 8000,
    maxReplyBytes: 300_000,
    maxBodyBytes: 2_000,
    hasKey: !!env('ANTHROPIC_API_KEY')?.trim(),
    translateDayLimit: 20,
    translateMonthLimit: int(env('AI_TRANSLATE_MONTH_LIMIT'), 300, 1, 5000),
    translateTimeoutMs: 4000,
    translateModel: 'claude-haiku-5-5',
    translateKeepHours: 30,
  };
}

export const userAgent = (cfg: Config): string => `EATnTRAIN/${APP_VERSION} (${cfg.contact})`;
