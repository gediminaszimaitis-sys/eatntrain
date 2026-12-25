// Fixed limits of the function. Nothing secret, nothing to set: the only settings it needs are the Supabase ones (keys.ts).
export type Config = {
  /** Largest request body, in bytes. */
  maxBodyBytes: number;
  /** Most records in one request (the database enforces the same 100 and 500 a day again). */
  maxRecords: number;
  /** Every refusal of a key takes at least this long (ms), whatever the reason. */
  minAuthFailMs: number;
};

export const DEFAULT_CONFIG: Config = { maxBodyBytes: 64 * 1024, maxRecords: 100, minAuthFailMs: 400 };
