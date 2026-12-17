import { expect, type Page } from '@playwright/test';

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
  const problems = await page.evaluate(() => {
    const out: string[] = [];
    let checked = 0;
    // The bottom tab bar is the container that holds exactly the five main tabs.
    document.querySelectorAll<HTMLElement>('[role=tab]').forEach((tab) => {
      const bar = tab.closest<HTMLElement>('[role=tablist]');
      if (!bar || bar.querySelectorAll('[role=tab]').length !== 5) return;
      const labels = Array.from(tab.querySelectorAll<HTMLElement>('div')).filter(
        (d) => d.children.length === 0 && d.textContent?.trim() && !getComputedStyle(d).fontFamily.includes('ionicons'),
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
    if (checked !== 5) out.push(`expected to check 5 tab labels, checked ${checked}`);
    return out;
  });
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
