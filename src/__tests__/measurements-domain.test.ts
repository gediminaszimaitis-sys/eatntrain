import {
  canLogWater, canLogWeightOn, dayWeights, DEFAULT_WATER_PORTION, gramsToKg, isWaterPortion, newestFirst, parseKg, TREND_MIN_WEIGH_INS, TREND_WARMUP_DAYS,
  timeOfDay, toMeasurement, waterTotal, WATER_PORTIONS, weightTrend, type Measurement,
} from '@/domain/measurements';

let n = 0;
const rec = (kind: 'weight' | 'water', amount: number, localDate: string, measuredAt = `${localDate}T08:00:00.000Z`): Measurement => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, kind, amount, localDate, measuredAt, clientId: `c${n}`, source: 'manual',
});
const w = (kg: number, day: string, at?: string) => rec('weight', Math.round(kg * 1000), day, at);

describe('water', () => {
  it('the total is the sum of the day\'s records; NO record is null (not 0)', () => {
    expect(waterTotal([])).toBeNull();
    expect(waterTotal([rec('water', 250, '2026-12-24'), rec('water', 330, '2026-12-24')])).toBe(580);
    expect(waterTotal([rec('weight', 80000, '2026-12-24')])).toBeNull(); // weight is not water
  });
  it('portions: 250 ml by default, only the four offered ones are accepted', () => {
    expect(DEFAULT_WATER_PORTION).toBe(250);
    expect([...WATER_PORTIONS]).toEqual([150, 250, 330, 500]);
    expect(isWaterPortion(330)).toBe(true);
    expect(isWaterPortion(300)).toBe(false);
    expect(isWaterPortion('250')).toBe(false);
  });
  it('water can be logged for today and 30 days back, not for later days and not further back', () => {
    expect(canLogWater('2026-12-24', '2026-12-24')).toBe(true);
    expect(canLogWater('2026-11-24', '2026-12-24')).toBe(true); // 30 days back
    expect(canLogWater('2026-11-23', '2026-12-24')).toBe(false); // 31
    expect(canLogWater('2026-12-25', '2026-12-24')).toBe(false);
  });
  it('lists the newest first, and the same moment by id', () => {
    const a = rec('water', 150, '2026-12-24', '2026-12-24T08:00:00.000Z');
    const b = rec('water', 250, '2026-12-24', '2026-12-24T09:00:00.000Z');
    const c = { ...rec('water', 330, '2026-12-24', '2026-12-24T09:00:00.000Z'), id: 'ffffffff-0000-4000-8000-000000000000' };
    expect(newestFirst([a, b, c]).map((r) => r.amount)).toEqual([330, 250, 150]);
  });
  it('shows the time of day in Vilnius', () => {
    expect(timeOfDay('2026-12-24T10:05:00.000Z')).toBe('12:05'); // winter: UTC+2
    expect(timeOfDay('2026-07-01T10:05:00.000Z')).toBe('13:05'); // summer: UTC+3
    expect(timeOfDay('not a time')).toBe('');
  });
});

describe('records from the database', () => {
  it('reads a row; a kind it does not know or a broken amount is dropped (null)', () => {
    expect(toMeasurement({ id: 'i', kind: 'water', amount: '250', local_date: '2026-12-24', measured_at: '2026-12-24T08:00:00Z', client_id: 'c' })).toEqual({
      id: 'i', kind: 'water', amount: 250, localDate: '2026-12-24', measuredAt: '2026-12-24T08:00:00Z', clientId: 'c', source: 'manual',
    });
    expect(toMeasurement({ id: 'i', kind: 'sleep', amount: 1, local_date: 'd', measured_at: 'm', client_id: 'c' })).toBeNull();
    expect(toMeasurement({ id: 'i', kind: 'weight', amount: 'abc', local_date: 'd', measured_at: 'm', client_id: 'c' })).toBeNull();
  });
});

describe('typing a weight', () => {
  it('takes a comma or a dot, rounds to 0.1 kg, stores grams', () => {
    expect(parseKg('84,3')).toEqual({ ok: true, grams: 84300 });
    expect(parseKg('84.3')).toEqual({ ok: true, grams: 84300 });
    expect(parseKg(' 84,37 ')).toEqual({ ok: true, grams: 84400 });
    expect(parseKg('84,34')).toEqual({ ok: true, grams: 84300 });
    expect(parseKg('80')).toEqual({ ok: true, grams: 80000 });
  });
  it('refuses empty, text, units, negative and out-of-range values (20..400 kg)', () => {
    for (const bad of ['', ' ', 'abc', '84 kg', '-5', '5', '19,9', '19.94', '400,1', '1e3', '84,,3', '84,3,1', '0']) expect(parseKg(bad)).toEqual({ ok: false });
    expect(parseKg('20')).toEqual({ ok: true, grams: 20000 });
    expect(parseKg('400')).toEqual({ ok: true, grams: 400000 });
    expect(parseKg('19,95')).toEqual({ ok: true, grams: 20000 }); // rounds up to 20,0
  });
  it('grams to kg', () => expect(gramsToKg(84300)).toBe(84.3));
  it('weight can be logged from 365 days back up to today', () => {
    expect(canLogWeightOn('2026-12-24', '2026-12-24')).toBe(true);
    expect(canLogWeightOn('2025-12-24', '2026-12-24')).toBe(true);
    expect(canLogWeightOn('2025-12-23', '2026-12-24')).toBe(false);
    expect(canLogWeightOn('2026-12-25', '2026-12-24')).toBe(false);
  });
});

describe('one weight per day', () => {
  it('the LAST record of the day counts; the same moment: the later id; other kinds are ignored; sorted by day', () => {
    const a = w(80, '2026-12-22', '2026-12-22T06:00:00.000Z');
    const b = w(81, '2026-12-22', '2026-12-22T18:00:00.000Z');
    const c = w(79, '2026-12-21');
    const same1 = { ...w(70, '2026-12-23', '2026-12-23T08:00:00.000Z'), id: 'a' };
    const same2 = { ...w(71, '2026-12-23', '2026-12-23T08:00:00.000Z'), id: 'b' };
    expect(dayWeights([b, a, same1, same2, c, rec('water', 250, '2026-12-22')]).map((d) => [d.date, d.grams])).toEqual([
      ['2026-12-21', 79000], ['2026-12-22', 81000], ['2026-12-23', 71000],
    ]);
  });
  it('several records on a day are all kept by the caller; this only picks the day\'s value', () => {
    expect(dayWeights([])).toEqual([]);
  });
});

describe('weight trend', () => {
  const TODAY = '2026-12-24';
  it('has one point for each shown day; days without a weighing are gaps (null), never 0', () => {
    const t = weightTrend([w(80, '2026-12-24'), w(81, '2026-12-22'), w(80.5, '2026-12-20')], TODAY, 7);
    expect(t.points).toHaveLength(7);
    expect(t.points[0].date).toBe('2026-12-18');
    expect(t.points[6].date).toBe('2026-12-24');
    expect(t.points.map((p) => p.kg)).toEqual([null, null, 80.5, null, 81, null, 80]);
    expect(t.points.every((p) => p.kg === null || p.kg > 0)).toBe(true);
  });
  it('fewer than 3 weigh-in days in the range: no trend is told (not enough), even if there are older weighings', () => {
    expect(TREND_MIN_WEIGH_INS).toBe(3);
    const t = weightTrend([w(80, '2026-12-24'), w(81, '2026-12-23'), w(82, '2026-11-30')], TODAY, 7);
    expect(t.weighIns).toBe(2);
    expect(t.enough).toBe(false);
    expect(t.currentKg).toBeNull();
    expect(t.changeKg).toBeNull();
  });
  it('no weighings at all: nothing known', () => {
    const t = weightTrend([], TODAY, 30);
    expect(t.weighIns).toBe(0);
    expect(t.enough).toBe(false);
    expect(t.points.every((p) => p.kg === null && p.trendKg === null)).toBe(true);
  });
  it('the change is from the TREND (end minus start), not from two raw days', () => {
    // steady 80 kg, then one odd morning of 83 kg on the last day: the raw change would be +3, the trend moves only a little
    const records = ['18', '19', '20', '21', '22', '23'].map((d) => w(80, `2026-12-${d}`)).concat(w(83, '2026-12-24'));
    const t = weightTrend(records, TODAY, 7);
    expect(t.enough).toBe(true);
    expect(t.changeKg).toBeCloseTo(0.6, 5); // 0.2 * (83 - 80)
    expect(t.currentKg).toBeCloseTo(80.6, 5);
    expect(t.points[6].kg).toBe(83);
  });
  it('the days before the range warm the smoothing up: the range does not start from one raw weighing', () => {
    expect(TREND_WARMUP_DAYS).toBe(30);
    // two earlier weighings (90, then 88) before the 7 shown days: the trend at the start is 0.8 * 90 + 0.2 * 88, not the raw 88
    const t = weightTrend([w(90, '2026-11-30'), w(88, '2026-12-10'), w(80, '2026-12-20'), w(80, '2026-12-22'), w(80, '2026-12-24')], TODAY, 7);
    expect(t.points[0].trendKg).toBeCloseTo(89.6, 5);
    expect(t.changeKg!).toBeLessThan(0);
  });
  it('a weighing outside warm-up + range is ignored', () => {
    const t = weightTrend([w(120, '2026-01-01'), w(80, '2026-12-20'), w(80, '2026-12-22'), w(80, '2026-12-24')], TODAY, 7);
    expect(t.currentKg).toBeCloseTo(80, 5);
  });
  it('a gap carries the trend on; before the first weighing there is none', () => {
    const t = weightTrend([w(80, '2026-12-22'), w(80, '2026-12-23'), w(80, '2026-12-24')], TODAY, 7);
    expect(t.points[0].trendKg).toBeNull();
    expect(t.points[4].trendKg).toBe(80);
    expect(t.changeKg).toBeCloseTo(0, 5);
  });
  it('several weighings on one day: the last one is the day\'s point', () => {
    const t = weightTrend([w(80, '2026-12-24', '2026-12-24T05:00:00.000Z'), w(81, '2026-12-24', '2026-12-24T17:00:00.000Z'), w(80, '2026-12-23'), w(80, '2026-12-22')], TODAY, 7);
    expect(t.points[6].kg).toBe(81);
    expect(t.weighIns).toBe(3);
  });
  it('is deterministic', () => {
    const r = [w(80, '2026-12-24'), w(81, '2026-12-23'), w(79, '2026-12-22')];
    expect(weightTrend(r, TODAY, 30)).toEqual(weightTrend(r, TODAY, 30));
  });
});
