// Finds the Supabase keys the function runs with. Supabase now gives the function SUPABASE_SECRET_KEYS and
// SUPABASE_PUBLISHABLE_KEYS (JSON: {"default":"sb_..."}); the older SUPABASE_SERVICE_ROLE_KEY and SUPABASE_ANON_KEY
// are still used when the new ones are missing. Nothing here is ever logged.
function fromJson(raw: string | undefined, prefix: string): string {
  if (!raw) return '';
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return '';
    const obj = parsed as Record<string, unknown>;
    const good = (v: unknown): v is string => typeof v === 'string' && v.startsWith(prefix);
    if (good(obj.default)) return obj.default;
    return Object.values(obj).find(good) ?? '';
  } catch {
    return '';
  }
}

export function readKeys(env: (name: string) => string | undefined): { serviceKey: string; publicKey: string } {
  return {
    serviceKey: fromJson(env('SUPABASE_SECRET_KEYS'), 'sb_secret_') || env('SUPABASE_SERVICE_ROLE_KEY') || '',
    publicKey: fromJson(env('SUPABASE_PUBLISHABLE_KEYS'), 'sb_publishable_') || env('SUPABASE_ANON_KEY') || env('SUPABASE_PUBLISHABLE_KEY') || '',
  };
}
