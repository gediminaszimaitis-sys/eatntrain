import { createScanFilter } from '../domain/scan-filter';

describe('scan filter: a code is accepted after the same text was read twice in a row', () => {
  it('one reading is not enough; two equal readings in a row are', () => {
    const f = createScanFilter();
    expect(f.feed('5901234123457', 1000)).toBeNull();
    expect(f.feed('5901234123457', 1200)).toBe('5901234123457');
  });
  it('a different text in between starts again (a misread frame is not accepted)', () => {
    const f = createScanFilter();
    expect(f.feed('5901234123457', 0)).toBeNull();
    expect(f.feed('5901234123458', 100)).toBeNull();
    expect(f.feed('5901234123457', 200)).toBeNull();
    expect(f.feed('5901234123457', 300)).toBe('5901234123457');
  });
  it('two readings too far apart do not count together', () => {
    const f = createScanFilter(1500);
    expect(f.feed('x', 0)).toBeNull();
    expect(f.feed('x', 2000)).toBeNull();
    expect(f.feed('x', 2500)).toBe('x');
  });
  it('reset forgets', () => {
    const f = createScanFilter();
    f.feed('x', 0);
    f.reset();
    expect(f.feed('x', 10)).toBeNull();
  });
});
