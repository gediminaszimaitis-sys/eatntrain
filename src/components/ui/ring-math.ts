// The numbers behind the progress ring: how much of the goal is reached, the overshoot arc, and how big the text inside may be.
// Pure code (no React): unit-tested. The look is in progress-ring.tsx.
import { STROKE } from '@/theme/shapes';

export const RING_NUMBER_MAX = 40;
/** The big number is never smaller than this (the owner's limit). */
export const RING_NUMBER_MIN = 24;
export const RING_LINE_MAX = 14;
/** The line under the number is never smaller than this (the smallest text of the app). */
export const RING_LINE_MIN = 12;
/** The text lies in at most this share of the inner circle's width (the owner: ~75 %). */
export const RING_SAFE_WIDTH = 0.75;
/** Dashes of the overshoot arc (px): the arc is dashed so that it differs from the full ring by SHAPE too, not by colour only. */
export const OVER_DASH = 5;
export const OVER_GAP = 3;
const GAP_BETWEEN_LINES = 2;
const ICON_GAP = 4;
const ICON_SIZE = 14;

export type RingModel = {
  /** A goal above 0 is set. */
  hasGoal: boolean;
  /** The share of the goal that is reached, 0..1 (the main ring). */
  fraction: number;
  /** More than the goal was eaten (exactly the goal is NOT over). */
  isOver: boolean;
  /** How much is above the goal (0 when not over). */
  overAmount: number;
  /** The length of the second arc as a share of the circle, 0..1 (more than +100 % is a full second circle). */
  overFraction: number;
  /** The real exceeded percentage, rounded to a whole number (can be above 100); null when not over or smaller than 1 %. */
  overPercent: number | null;
  /** Over, but by less than 1 %: shown as "+<1 %". */
  overUnderOnePercent: boolean;
};

export function ringModel(value: number, goal: number | null): RingModel {
  const hasGoal = goal !== null && goal > 0;
  if (!hasGoal) return { hasGoal: false, fraction: 0, isOver: false, overAmount: 0, overFraction: 0, overPercent: null, overUnderOnePercent: false };
  const fraction = Math.min(1, Math.max(0, value / goal));
  const isOver = value > goal;
  if (!isOver) return { hasGoal, fraction, isOver: false, overAmount: 0, overFraction: 0, overPercent: null, overUnderOnePercent: false };
  const overAmount = value - goal;
  const percent = (overAmount * 100) / goal;
  const under = percent < 1;
  return { hasGoal, fraction: 1, isOver, overAmount, overFraction: Math.min(1, overAmount / goal), overPercent: under ? null : Math.round(percent), overUnderOnePercent: under };
}

/**
 * The dash list (SVG `stroke-dasharray`) that draws a dashed arc of length `arcLength` from the start of a circle of length `circumference`
 * and nothing after it. The dashes and gaps together span exactly `arcLength`; the last entry is a gap as long as the whole circle.
 */
export function overDash(arcLength: number, circumference: number, dash = OVER_DASH, gap = OVER_GAP): number[] {
  const out: number[] = [];
  const total = Math.max(0, Math.min(arcLength, circumference));
  if (total === 0) return [0, circumference];
  let pos = 0;
  while (pos < total) {
    const d = Math.min(dash, total - pos);
    out.push(d);
    pos += d;
    if (pos < total) {
      const g = Math.min(gap, total - pos);
      out.push(g);
      pos += g;
    }
  }
  if (out.length % 2 === 1) out.push(circumference);
  else out.push(0, circumference);
  return out;
}

// ---- text width (an estimate; the e2e test measures the real thing) ----

/** JetBrains Mono: every character is exactly 0.6 em wide. */
export const MONO_ADVANCE = 0.6;

/** Inter (semi-bold, equal-width digits) width of a text in em: a careful, slightly wide estimate. */
export function interEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    if (/[0-9]/.test(ch)) em += 0.65;
    else if (ch === ' ' || ch === '\u00A0') em += 0.3;
    else if (ch === '%') em += 0.92;
    else if (ch === '+' || ch === '<' || ch === '−') em += 0.65;
    else if (ch === '·' || ch === ',' || ch === '.') em += 0.3;
    else if (/[A-ZĄČĘĖĮŠŲŪŽ]/.test(ch)) em += 0.7;
    else em += 0.58;
  }
  return em * 1.04;
}

export const monoEm = (text: string): number => [...text].length * MONO_ADVANCE;

/**
 * The largest font size (min..max) at which `text` is at most `maxWidth` px wide. `advance` is the width of one character in em (a number),
 * or a function that gives the whole text's width in em. `fits` is false when even `min` is too big (the caller then uses a shorter text).
 */
export function fitFontSize(text: string, maxWidth: number, o: { min: number; max: number; advance: number | ((text: string) => number) }): { size: number; fits: boolean } {
  const em = typeof o.advance === 'number' ? [...text].length * o.advance : o.advance(text);
  if (em <= 0) return { size: o.max, fits: true };
  const size = Math.min(o.max, Math.floor((maxWidth / em) * 100) / 100);
  if (size < o.min) return { size: o.min, fits: false };
  return { size: Math.floor(size), fits: true };
}

/** One possible line under the number: its words and whether the icon goes in front of it. */
export type RingLine = { text: string; icon: boolean };

export type RingTextPlan = {
  numberSize: number;
  numberHeight: number;
  /** The line under the number: the chosen text (the longest that fits at a size of at least RING_LINE_MIN), its font size and height. */
  lineText: string;
  /** The chosen candidate has its icon. */
  withIcon: boolean;
  lineSize: number;
  lineHeight: number;
  /** The icon in front of the line (0 = none) and the gap after it. */
  iconSize: number;
  iconGap: number;
  /** False only when even the shortest text does not fit at the smallest size (should not happen for 176 and 140). */
  fits: boolean;
};

/** Half the width of a box whose farthest edge is `y` from the centre, inside a circle of radius `radius` (0.96: a little room). */
const halfChord = (radius: number, y: number): number => (y >= radius ? 0 : Math.sqrt(radius * radius - y * y) * 0.96);

/**
 * What goes inside the ring and how big: the number (Mono, 24–40 px) and ONE line under it (Inter, 12–14 px, optionally with an icon).
 * All text must lie in the inner circle (inner diameter = size − 2 × stroke) and in at most 75 % of its width. When the line does not fit,
 * first its font gets smaller (to 12 px), then the next, shorter text of `lineCandidates` is tried (the longest first).
 */
export function ringTextPlan(size: number, numberText: string, lineCandidates: readonly RingLine[]): RingTextPlan {
  const radius = size / 2 - STROKE.ring;
  const cap = 2 * radius * RING_SAFE_WIDTH;
  const lineHeightOf = (s: number) => Math.ceil(s * 1.3);
  const numberHeightOf = (s: number) => Math.ceil(s * 1.12);

  // the block is centred: its top is at -H/2; a box's farthest edge from the centre decides how wide it may be
  const widthLimit = (top: number, bottom: number) => Math.min(cap, 2 * halfChord(radius, Math.max(Math.abs(top), Math.abs(bottom))));

  const lineMin = RING_LINE_MIN;
  const plan = (numberSize: number): RingTextPlan => {
    const nh = numberHeightOf(numberSize);
    let chosen: { line: RingLine; size: number } | null = null;
    // the line's height depends on its size; the box of each size is used for the position
    for (const line of lineCandidates) {
      const extra = line.icon ? ICON_SIZE + ICON_GAP : 0;
      for (let s = RING_LINE_MAX; s >= lineMin; s--) {
        const lh = lineHeightOf(s);
        const H = nh + GAP_BETWEEN_LINES + lh;
        const top = -H / 2 + nh + GAP_BETWEEN_LINES;
        const limit = widthLimit(top, H / 2);
        if (interEm(line.text) * s + extra <= limit) {
          chosen = { line, size: s };
          break;
        }
      }
      if (chosen) break;
    }
    const fits = chosen !== null;
    const last = lineCandidates[lineCandidates.length - 1] ?? { text: '', icon: false };
    const line = chosen?.line ?? last;
    const lineSize = chosen?.size ?? lineMin;
    return { numberSize, numberHeight: nh, lineText: line.text, withIcon: line.icon, lineSize, lineHeight: lineHeightOf(lineSize), iconSize: line.icon ? ICON_SIZE : 0, iconGap: line.icon ? ICON_GAP : 0, fits };
  };

  // the number: the biggest size (40 down to 24) at which it fits both the 75 % width and the circle at its place
  for (let s = RING_NUMBER_MAX; s >= RING_NUMBER_MIN; s--) {
    const nh = numberHeightOf(s);
    const p = plan(s);
    const H = nh + GAP_BETWEEN_LINES + p.lineHeight;
    const limit = widthLimit(-H / 2, -H / 2 + nh);
    if (monoEm(numberText) * s <= limit) return plan(s);
  }
  return plan(RING_NUMBER_MIN);
}
