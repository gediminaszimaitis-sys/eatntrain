// A live camera reads many frames; one of them can be a misread. A code is accepted when the same text has been read twice in a
// row (within a short time). The check digit is checked on top of that by parseBarcode. No React here.

export type ScanFilter = {
  /** Gives the text back once it has been seen twice in a row within `windowMs`; otherwise null. */
  feed(text: string, nowMs?: number): string | null;
  reset(): void;
};

export function createScanFilter(windowMs = 1500, clock: () => number = Date.now): ScanFilter {
  let last: { text: string; at: number } | null = null;
  return {
    feed(text, nowMs = clock()) {
      const seen = last;
      last = { text, at: nowMs };
      return seen && seen.text === text && nowMs - seen.at <= windowMs ? text : null;
    },
    reset() {
      last = null;
    },
  };
}
