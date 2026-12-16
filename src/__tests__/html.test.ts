import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const html = readFileSync(join(__dirname, '../../public/index.html'), 'utf8');

describe('public/index.html (web page template)', () => {
  it('declares Lithuanian as the page language', () => {
    expect(html).toMatch(/<html[^>]*\blang="lt"/);
    expect(html).not.toMatch(/lang="en"/);
  });
  it('lets the page extend under notches (viewport-fit=cover)', () => {
    expect(html).toContain('viewport-fit=cover');
  });
});
