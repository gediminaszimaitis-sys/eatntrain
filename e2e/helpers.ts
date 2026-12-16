import type { Page } from '@playwright/test';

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
