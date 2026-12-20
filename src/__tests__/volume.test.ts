import { parseVolume, volumeMl } from '../domain/volume';

describe('reading a volume from pack text', () => {
  it.each([
    ['330 ml', 330], ['330ml', 330], ['33 cl', 330], ['33cl', 330], ['0,5 l', 500], ['0.5 L', 500], ['1 l', 1000], ['1,5 l', 1500], ['1 litre', 1000],
    ['2 dl', 200], ['250 ML', 250], ['Gazuotas gėrimas 500 ml', 500], ['1 portion (330 ml)', 330], ['1.5l', 1500],
  ])('%s -> %s ml', (text, ml) => {
    expect(volumeMl(text)).toBe(ml);
    expect(parseVolume(text)?.count).toBeNull();
  });
  it('a multi-pack is the size of ONE unit, never the sum', () => {
    expect(parseVolume('6 x 330 ml')).toEqual({ ml: 330, count: 6 });
    expect(parseVolume('6x330ml')).toEqual({ ml: 330, count: 6 });
    expect(parseVolume('6 × 33 cl')).toEqual({ ml: 330, count: 6 });
    expect(parseVolume('24 * 0,5 l')).toEqual({ ml: 500, count: 24 });
    expect(parseVolume('330 ml x 6')).toEqual({ ml: 330, count: 6 });
    expect(volumeMl('4 x 1 l')).toBe(1000);
    expect(parseVolume('1 x 250 ml')).toEqual({ ml: 250, count: null });
  });
  it('text without a volume, weights, nonsense and huge numbers give null', () => {
    for (const t of ['', '500 g', '1 kg', 'ml', 'l', 'abc', '12', '0 ml', '25000 ml', '21 l', '0 x 330 ml', null, undefined, 330, {}]) {
      expect(volumeMl(t)).toBeNull();
    }
  });
  it('a number glued to other digits is not read as a volume', () => {
    expect(volumeMl('3017620422003 ml')).toBeNull();
    expect(volumeMl('v1.2.3 l')).toBeNull();
  });
  it('the first volume in the text wins', () => {
    expect(volumeMl('1 l (33 cl samples)')).toBe(1000);
  });
});
