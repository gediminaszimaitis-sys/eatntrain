import { expect, type Page } from '@playwright/test';

import { lt } from '../src/i18n/lt';

export const SHOT_DIR = process.env.SCREENSHOT_DIR ?? 'test-results/screens';
export const VIEW = { width: 360, height: 740 };

/** Grows the browser window so the whole scrollable content (and the tab bar) is visible in one shot. */
export async function fitContent(page: Page) {
  await page.setViewportSize(VIEW);
  await page.waitForTimeout(150);
  const extra = await page.evaluate(() => {
    let max = 0;
    document.querySelectorAll<HTMLElement>('*').forEach((el) => {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) {
        max = Math.max(max, el.scrollHeight - el.clientHeight);
      }
    });
    return max;
  });
  if (extra > 0) {
    await page.setViewportSize({ width: VIEW.width, height: VIEW.height + extra + 8 });
    await page.waitForTimeout(150);
  }
}

export async function shot(page: Page, name: string, scheme: string, full = true) {
  if (full) await fitContent(page);
  await page.screenshot({ path: `${SHOT_DIR}/${name}-${scheme}.png` });
  await page.setViewportSize(VIEW);
}

/** Smallest font size (px) of any visible text on the page. */
export function minFontSize(page: Page): Promise<number> {
  return page.evaluate(() => {
    let min = Infinity;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim()) continue;
      const el = n.parentElement!;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || st.visibility === 'hidden' || st.display === 'none') continue;
      min = Math.min(min, parseFloat(st.fontSize));
    }
    return min;
  });
}

/** Presses the centre "+" of the bottom bar (it replaced the "Įrašyti" tab) and waits for the log screen. */
export async function openLog(page: Page) {
  // a tab bar hidden under a product screen may still be in the page: only the shown one counts
  await page.getByTestId('tab-plus').filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: lt.log.title, level: 1 })).toBeVisible();
}

/** A button by its name, without the centre "+" of the bar (its name is also "Įrašyti", like the save buttons of forms). */
export function buttonNamed(page: Page, name: string | RegExp, exact = false) {
  return page.getByRole('button', { name, exact }).and(page.locator(':not([data-testid=tab-plus])'));
}

/** Local calendar day in Europe/Vilnius, `daysAgo` days back, as YYYY-MM-DD. */
export function vilniusDay(daysAgo = 0): string {
  const t = new Date(Date.now() - daysAgo * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vilnius' }).format(t);
}

/**
 * The bottom tab labels must show their full height, descenders included (ę, į, y, ų):
 * enough line height, no overflowing content, and no clipping parent cutting the text.
 */
export async function expectTabLabelsNotClipped(page: Page) {
  const problems = await page.evaluate((names) => {
    const out: string[] = [];
    let checked = 0;
    // The bottom tab bar is the container that holds exactly the four main tabs.
    document.querySelectorAll<HTMLElement>('[role=tab]').forEach((tab) => {
      const bar = tab.closest<HTMLElement>('[role=tablist]');
      if (!bar || bar.querySelectorAll('[role=tab]').length !== 4 || !bar.textContent?.includes(names.day)) return; // not the 4 modes of the log screen
      const labels = Array.from(tab.querySelectorAll<HTMLElement>('div')).filter(
        (d) => d.children.length === 0 && d.textContent?.trim(),
      );
      for (const label of labels) {
        const name = label.textContent!.trim();
        checked += 1;
        const st = getComputedStyle(label);
        const fontSize = parseFloat(st.fontSize);
        const lineHeight = parseFloat(st.lineHeight);
        if (!(lineHeight >= fontSize * 1.25)) out.push(`${name}: lineHeight ${st.lineHeight} is too small for ${st.fontSize}`);
        if (label.scrollHeight > label.clientHeight + 0.5) out.push(`${name}: scrollHeight ${label.scrollHeight} > clientHeight ${label.clientHeight}`);
        const range = document.createRange();
        range.selectNodeContents(label);
        const text = range.getBoundingClientRect();
        for (let el: HTMLElement | null = label; el && el !== bar.parentElement; el = el.parentElement) {
          const cs = getComputedStyle(el);
          const clips = [cs.overflowX, cs.overflowY].some((o) => o !== 'visible');
          const box = el.getBoundingClientRect();
          if (el.scrollHeight > el.clientHeight + 0.5 && clips) out.push(`${name}: parent content taller than its box (${el.tagName})`);
          if (clips && (text.bottom > box.bottom + 0.5 || text.top < box.top - 0.5)) out.push(`${name}: text is cut by an overflow:hidden parent`);
        }
        const barBox = bar.getBoundingClientRect();
        if (text.bottom > barBox.bottom - 2 || text.bottom > window.innerHeight) out.push(`${name}: text touches the bottom edge`);
      }
    });
    if (checked !== 4) out.push(`expected to check 4 tab labels, checked ${checked}`);
    return out;
  }, { day: lt.tabs.day });
  expect(problems, `tab bar labels are clipped:\n${problems.join('\n')}`).toEqual([]);
}

/**
 * How many elements with this test id are really on top at their centre. The tab screens that are not
 * shown stay in the page behind the active one, so a plain "visible" count would include them.
 */
export function shownOnTop(page: Page, testId: string): Promise<number> {
  return page.evaluate((id) => {
    return Array.from(document.querySelectorAll(`[data-testid="${id}"]`)).filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!hit && el.contains(hit);
    }).length;
  }, testId);
}

/**
 * Text never leaves its own box: a visible text is not wider than its element (cut off or spilling over), does not stick out of a clipping
 * parent, and stays inside the 360 px window. Returns one line per problem (empty = fine). `ignore` lists known problems
 * (a part of the "name: problem" line), each with a reason in the test that passes it.
 */
export async function noTextOverflow(page: Page, ignore: readonly string[] = []): Promise<string[]> {
  const found = await page.evaluate(() => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim();
      const el = n.parentElement;
      if (!text || !el || seen.has(el)) continue;
      seen.add(el);
      const st = getComputedStyle(el);
      if (st.visibility === 'hidden' || st.display === 'none') continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // the visually hidden heading of a screen (1 × 1 px, for screen readers) is meant to be clipped
      const box = el.getBoundingClientRect();
      if (box.width <= 1 && box.height <= 1) continue;
      const name = `${text.slice(0, 40)}`;
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) out.push(`${name}: wider than its box (${el.scrollWidth} > ${el.clientWidth})`);
      if (r.left < -0.5 || r.right > document.documentElement.clientWidth + 0.5) out.push(`${name}: outside the window (${Math.round(r.left)}–${Math.round(r.right)})`);
      for (let p: HTMLElement | null = el; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p);
        if (o.overflowX === 'hidden' || o.overflowX === 'clip') {
          const pr = p.getBoundingClientRect();
          if (pr.width > 0 && (r.left < pr.left - 1 || r.right > pr.right + 1)) out.push(`${name}: cut off by its parent (${Math.round(r.left)}–${Math.round(r.right)} vs ${Math.round(pr.left)}–${Math.round(pr.right)})`);
          break;
        }
      }
    }
    return out;
  });
  return found.filter((line) => !ignore.some((k) => line.includes(k)));
}

/** Places where text does not fit. EMPTY at the end of UI.1: a new problem is a bug of the screen, not a line to add here. */
export const KNOWN_ISSUES: Record<string, readonly string[]> = {};

/**
 * Text is readable in the current theme: every visible text has at least `min` : 1 contrast against the colour it really lies on
 * (the first opaque background up its parents, semi-transparent ones blended), so black on dark or lime on white is found.
 * Text over a picture (the photo, the camera) and disabled controls are skipped. Returns one line per problem (empty = fine).
 */
export async function textContrastProblems(page: Page, min = 3): Promise<string[]> {
  return page.evaluate((minRatio) => {
    type Rgba = [number, number, number, number];
    const parse = (c: string): Rgba | null => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (m) {
        const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
        return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
      }
      return null;
    };
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const blend = (top: Rgba, bottom: number[]): number[] => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3]));
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    const media = Array.from(document.querySelectorAll('img,video,canvas')).map((m) => m.getBoundingClientRect()).filter((r) => r.width > 60 && r.height > 60);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim();
      const el = n.parentElement;
      if (!text || !el || seen.has(el)) continue;
      seen.add(el);
      const st = getComputedStyle(el);
      if (st.visibility === 'hidden' || st.display === 'none') continue;
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      if (el.closest('[aria-disabled=true],[disabled]')) continue;
      if (media.some((r) => box.left < r.right && box.right > r.left && box.top < r.bottom && box.bottom > r.top)) continue;
      // the colour the text lies on: walk up and blend the backgrounds until one is opaque
      const layers: Rgba[] = [];
      let opaque = false;
      for (let p: HTMLElement | null = el; p; p = p.parentElement) {
        const bg = parse(getComputedStyle(p).backgroundColor);
        if (bg && bg[3] > 0) {
          layers.push(bg);
          if (bg[3] >= 1) {
            opaque = true;
            break;
          }
        }
      }
      let under: number[] = opaque ? [0, 0, 0] : [255, 255, 255];
      for (let i = layers.length - 1; i >= 0; i -= 1) under = layers[i][3] >= 1 ? layers[i].slice(0, 3) : blend(layers[i], under);
      const fg = parse(st.color);
      if (!fg) continue;
      const text3 = blend(fg, under);
      const [hi, lo] = [lum(text3), lum(under)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      if (ratio < minRatio) out.push(`${text.slice(0, 40)}: contrast ${ratio.toFixed(2)} (text rgb(${text3.map(Math.round)}) on rgb(${under.map(Math.round)}))`);
    }
    return out;
  }, min);
}

/** Diena: opens the "Detalės" sheet (the big kcal ring, B / R / A bars, "Liko ...", sums) with a tap on the kcal tile of the header. */
export async function openDayDetails(page: Page) {
  await page.getByTestId('tile-kcal').filter({ visible: true }).click(); // a Diena tab kept mounted behind another tab is hidden, not removed
  await expect(page.getByRole('dialog', { name: lt.dayHeader.detailsTitle })).toBeVisible();
}

/** Closes the "Detalės" sheet with the Escape key. */
export async function closeDayDetails(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: lt.dayHeader.detailsTitle })).toHaveCount(0);
}
