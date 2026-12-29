// What the "Aprašyti tekstu" screen keeps ONLY while the person is away on the label photo screen ("Nufotografuoti etiketę") and
// comes back: the text, the answer and every correction. Lives only in memory (a reload starts over, like the photo review).
import type { Choice, TextLine, TextResponse } from '@/domain/text-log';

/** The review of one answer: the lines with every correction, the changes of day / meal per group, the batch ids and what is already logged. */
export type TextSession = {
  requestId: string;
  lines: TextLine[];
  /** A group the person changed: its key -> the day and / or meal chosen. */
  overrides: Record<string, Partial<Choice>>;
  /** One batch id per day + meal that is logged (made once, so a retry never opens a second batch). */
  batchIds: Record<string, string>;
  /** client ids of the lines that are already logged (a retry after a half-done log skips them). */
  logged: string[];
  /** Entries written so far (for the notice after the last group). */
  loggedCount: number;
  touched: boolean;
};

export type TextDraft = {
  /** The day that was open when the screen was opened ("diena" in the link). */
  day: string | null;
  /** The meal from the link ("valgis"), kept the same way. */
  meal: string | null;
  text: string;
  requestId: string | null;
  sentText: string | null;
  response: TextResponse | null;
  session: TextSession | null;
  /** The line that asked for a label photo (the review opens again with it). */
  labelLine: string | null;
  /** A product that was just saved from a label: the line that asked for it takes it. */
  created: { id: string; name: string; basis: 'g' | 'ml' } | null;
  /**
   * True only while the person is away on the label photo screen and will come back to this review.
   * A fresh open of "Aprašyti tekstu" (this is false) always starts empty; the screen sets it when it opens the label screen
   * and clears it when it gets focus again (so a trip that ends with "Atgal" does not leave a stale marker).
   */
  returning: boolean;
};

const blank = (): TextDraft => ({ day: null, meal: null, text: '', requestId: null, sentText: null, response: null, session: null, labelLine: null, created: null, returning: false });

export const textDraft: TextDraft = blank();

export function resetTextDraft(): void {
  Object.assign(textDraft, blank());
}
