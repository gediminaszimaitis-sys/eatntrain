import { formatKcal, formatNumber, formatSigned, parseDecimal, withUnit } from '@/i18n/format';

const NBSP = '\u00A0';
const NARROW = '\u202F';

describe('formatNumber', () => {
  it('uses a decimal comma', () => expect(formatNumber(84.3, 1)).toBe('84,3'));
  it('groups thousands with a space', () => {
    expect(formatNumber(1234)).toBe(`1${NARROW}234`);
    expect(formatNumber(1234567.5, 1)).toBe(`1${NARROW}234${NARROW}567,5`);
  });
  it('the group gap is the narrow no-break space U+202F, never the wide NBSP or a plain space', () => {
    const t = formatNumber(2350);
    expect(t).toBe('2\u202F350');
    expect(t).not.toMatch(/[\u00A0 ]/);
  });
  it('does not group numbers below 1000', () => expect(formatNumber(999)).toBe('999'));
  it('rounds and drops trailing zeros', () => {
    expect(formatNumber(2.04, 1)).toBe('2');
    expect(formatNumber(2.06, 1)).toBe('2,1');
  });
  it('uses a real minus sign and never shows "−0"', () => {
    expect(formatNumber(-1.2, 1)).toBe('\u22121,2');
    expect(formatNumber(-0.01, 1)).toBe('0');
  });
  it('never contains a decimal dot', () => expect(formatNumber(3.14159, 2)).not.toContain('.'));
});

describe('formatSigned / units', () => {
  it('shows + for gains', () => expect(formatSigned(0.4, 1)).toBe('+0,4'));
  it('shows − for losses', () => expect(formatSigned(-1.2, 1)).toBe('\u22121,2'));
  it('shows plain 0', () => expect(formatSigned(0, 1)).toBe('0'));
  it('joins number and unit with a non-breaking space', () => {
    expect(withUnit(150, 'g')).toBe(`150${NBSP}g`);
    expect(formatKcal(2300)).toBe(`2${NARROW}300${NBSP}kcal`);
  });
});

describe('parseDecimal', () => {
  it('accepts all four spaces between thousands: plain, NBSP, narrow NBSP, thin space', () => {
    for (const sp of [' ', '\u00A0', '\u202F', '\u2009']) expect(parseDecimal(`1${sp}250`)).toBe(1250);
    expect(parseDecimal(formatNumber(12345.5, 1))).toBe(12345.5);
  });
  it.each([['150', 150], ['150,5', 150.5], ['150.5', 150.5], ['1 250', 1250], [' 84,3 ', 84.3]])('parses %p', (input, out) =>
    expect(parseDecimal(input)).toBe(out),
  );
  it.each(['', 'abc', '1,2,3', '-5', '12g'])('rejects %p', (input) => expect(parseDecimal(input)).toBeNull());
});

describe('dateLabelShort', () => {
  it('abbreviated weekday, month and day: one short line', () => {
    const { dateLabelShort } = jest.requireActual('@/features/eat/day-label') as typeof import('@/features/eat/day-label');
    expect(dateLabelShort('2026-12-29')).toBe('Antr., gruodžio 29\u00a0d.');
    expect(dateLabelShort('2026-08-28')).toBe('Penkt., rugpjūčio 28\u00a0d.');
  });
});
