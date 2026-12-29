import { expect, test } from '@playwright/test';

import { noTextOverflow, textContrastProblems } from './helpers';

// The two checks of UI.1 must really find what they are for (otherwise "green" would prove nothing).
test.describe('text checks find real problems', () => {
  test('contrast: black on dark, lime on white, text on a half-transparent layer; not text over a picture or disabled', async ({ page }) => {
    await page.setContent(`<body style="margin:0;background:#0B0C0B">
      <p id=a style="color:#000">black on dark</p>
      <div style="background:#fff"><p id=b style="color:#C8F031">lime on white</p></div>
      <div style="background:rgba(255,255,255,0.1)"><p id=c style="color:#111">half transparent</p></div>
      <p id=d style="color:#F2F4F0">fine text</p>
      <button disabled style="color:#000;background:#0B0C0B">disabled</button>
      <div style="position:relative"><img width=200 height=100 src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><span style="position:absolute;left:0;top:0;color:#000">over picture</span></div>
    </body>`);
    const found = (await textContrastProblems(page)).map((l) => l.split(':')[0]);
    expect(found).toEqual(['black on dark', 'lime on white', 'half transparent']);
  });

  test('overflow: wider than its box, and outside the window', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.setContent(`<body style="margin:0"><div style="width:100px;overflow:hidden"><span>ThisIsAVeryLongWordThatDoesNotFitInTheBox</span></div><div style="margin-left:300px;white-space:nowrap">outside the window</div></body>`);
    const problems = await noTextOverflow(page);
    expect(problems.join('\n')).toMatch(/cut off by its parent/);
    expect(problems.join('\n')).toMatch(/outside the window/);
  });
});
