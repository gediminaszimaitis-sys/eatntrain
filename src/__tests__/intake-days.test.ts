import { classifyDay, intakeDays, summarize, type IntakeEntry } from '@/domain/intake-days';

const e = (kcal: number | null, proteinG?: number | null, localDate = '2027-02-10'): IntakeEntry => ({ localDate, kcal, proteinG });
const many = (n: number, kcal: number | null): IntakeEntry[] => Array.from({ length: n }, () => e(kcal));

describe('which days count (owner rule 2026-12-27)', () => {
  it('a day without entries does not count', () => {
    expect(classifyDay('2027-02-10', []).status).toBe('no_entries');
  });
  it('a real low-intake day counts: 3 entries 600 kcal, 2 entries 700 kcal (no minimum of entries or kcal)', () => {
    const low3 = classifyDay('2027-02-10', [e(200), e(150), e(250)]);
    expect(low3.status).toBe('counted');
    expect(low3.kcal).toBe(600);
    const low2 = classifyDay('2027-02-10', [e(300), e(400)]);
    expect(low2.status).toBe('counted');
    expect(low2.kcal).toBe(700);
    expect(classifyDay('2027-02-10', [e(125), e(125)]).status).toBe('counted'); // 250 kcal in 2 entries still counts (the whole day is not under 200)
  });
  it('a whole day under 200 kcal (coffee and tea, 0 kcal) is "tiny_day"; exactly 200 counts; one lonely entry stays "not_logged"', () => {
    const d = classifyDay('2027-02-10', [e(0), e(0)]);
    expect(d.status).toBe('tiny_day');
    expect(d.kcal).toBeNull();
    expect(classifyDay('2027-02-10', [e(100), e(50)]).status).toBe('tiny_day'); // 150
    expect(classifyDay('2027-02-10', [e(100), e(99)]).status).toBe('tiny_day'); // 199
    expect(classifyDay('2027-02-10', [e(100), e(100)]).status).toBe('counted'); // exactly 200
    expect(classifyDay('2027-02-10', [e(250), e(0)]).status).toBe('counted'); // 250 in 2 entries
    expect(classifyDay('2027-02-10', [e(10)]).status).toBe('not_logged'); // the lonely-entry rule comes first
    expect(summarize([d, classifyDay('2027-02-11', [e(900), e(900)])]).excluded).toEqual({ days: 1, unknownKcal: 0, notLogged: 0, tinyDay: 1, noEntries: 0 });
  });
  it('exactly one entry under 500 kcal is "not logged"; one entry of 500 kcal or more counts', () => {
    expect(classifyDay('2027-02-10', [e(300)]).status).toBe('not_logged');
    expect(classifyDay('2027-02-10', [e(499)]).status).toBe('not_logged');
    expect(classifyDay('2027-02-10', [e(500)]).status).toBe('counted');
    expect(classifyDay('2027-02-10', [e(1800)]).status).toBe('counted');
  });
  it('more than 10 % of the entries without kcal: not counted; exactly 10 % still counts', () => {
    const twenty = [...many(8, 250), e(null), e(null)]; // 2 of 10 = 20 %
    expect(classifyDay('2027-02-10', twenty).status).toBe('unknown_kcal');
    const ten = [...many(9, 250), e(null)]; // 1 of 10 = 10 %
    const day = classifyDay('2027-02-10', ten);
    expect(day.status).toBe('counted');
    expect(day.kcal).toBe(2250); // the known entries only: the unknown one is not 0 and not a guess
    expect(day.unknown).toBe(1);
    expect(classifyDay('2027-02-10', [...many(8, 250), e(null)]).status).toBe('unknown_kcal'); // 1 of 9 = 11 %
    expect(classifyDay('2027-02-10', [e(null)]).status).toBe('unknown_kcal');
    expect(classifyDay('2027-02-10', [e(null), e(null)]).kcal).toBeNull(); // no sum at all
  });
  it('a non-finite kcal counts as unknown, never as a number', () => {
    expect(classifyDay('2027-02-10', [e(Number.NaN), e(300), e(400)]).status).toBe('unknown_kcal');
  });
  it('protein of a day is known only when EVERY entry has it (a partial sum would be too low)', () => {
    expect(classifyDay('2027-02-10', [e(300, 20), e(400, 30)]).proteinG).toBe(50);
    expect(classifyDay('2027-02-10', [e(300, 20), e(400, null)]).proteinG).toBeNull();
    expect(classifyDay('2027-02-10', [e(300), e(400)]).proteinG).toBeNull();
    expect(classifyDay('2027-02-10', [e(300, 0), e(400, 0)]).proteinG).toBe(0); // a real 0 is known
  });
});

describe('days of a range', () => {
  const entries: IntakeEntry[] = [
    { localDate: '2027-02-09', kcal: 2000 }, // before the range
    { localDate: '2027-02-10', kcal: 800 }, { localDate: '2027-02-10', kcal: 900 },
    { localDate: '2027-02-12', kcal: 300 }, // one small entry
    { localDate: '2027-02-14', kcal: 1000 }, // after the range
  ];
  it('gives every day of the range, in order, and ignores entries outside it', () => {
    const days = intakeDays(entries, '2027-02-10', '2027-02-12');
    expect(days.map((d) => [d.date, d.status])).toEqual([['2027-02-10', 'counted'], ['2027-02-11', 'no_entries'], ['2027-02-12', 'not_logged']]);
  });
  it('summarizes: counted, excluded by reason, average of the counted days only', () => {
    const s = summarize(intakeDays(entries, '2027-02-10', '2027-02-12'));
    expect(s).toEqual({ days: 3, counted: 1, excluded: { days: 2, unknownKcal: 0, notLogged: 1, tinyDay: 0, noEntries: 1 }, someUnknown: 0, avgKcal: 1700 });
    expect(summarize([]).avgKcal).toBeNull();
    expect(summarize(intakeDays([], '2027-02-10', '2027-02-11')).avgKcal).toBeNull(); // nothing logged: unknown, not 0
  });
  it('counts the days that count with some unknown entries', () => {
    const list = [...many(9, 250), e(null)];
    const s = summarize(intakeDays(list, '2027-02-10', '2027-02-10'));
    expect(s.counted).toBe(1);
    expect(s.someUnknown).toBe(1);
  });
});
