import { CARD_IDS, DEFAULT_ORDER, defaultCards, moveCard, parseDayCards, serializeDayCards, toggleHidden } from '@/domain/day-cards';

describe('Day cards: parse', () => {
  it('nothing stored, garbage or the wrong shape gives the default (nothing hidden)', () => {
    for (const bad of [null, undefined, '', 'not json', '[]', '"x"', '42', 'null', '{']) expect(parseDayCards(bad)).toEqual(defaultCards());
  });
  it('the default is meals, then water and weight, then more nutrients, then the day copy', () => {
    expect(DEFAULT_ORDER).toEqual(['water', 'weight', 'more', 'copyDay']);
    expect([...CARD_IDS].sort()).toEqual([...DEFAULT_ORDER].sort());
  });
  it('keeps a valid stored order and hidden list', () => {
    const s = serializeDayCards({ order: ['copyDay', 'water', 'more', 'weight'], hidden: ['water'] });
    expect(parseDayCards(s)).toEqual({ order: ['copyDay', 'water', 'more', 'weight'], hidden: ['water'] });
  });
  it('drops unknown ids and repeated ids, in both lists', () => {
    const got = parseDayCards(JSON.stringify({ order: ['more', 'bogus', 'more', 7, null, 'water', 'weight', 'copyDay'], hidden: ['x', 'weight', 'weight', {}] }));
    expect(got).toEqual({ order: ['more', 'water', 'weight', 'copyDay'], hidden: ['weight'] });
  });
  it('a card missing from the stored order (added in a later version) is put at its default place', () => {
    // stored before "more" existed: it comes back right after "weight", where it is by default
    expect(parseDayCards(JSON.stringify({ order: ['water', 'weight', 'copyDay'], hidden: [] })).order).toEqual(['water', 'weight', 'more', 'copyDay']);
    // the person had moved the copy block first: a missing "water" has no card before it, so it goes first
    expect(parseDayCards(JSON.stringify({ order: ['copyDay', 'more', 'weight'], hidden: [] })).order).toEqual(['water', 'copyDay', 'more', 'weight']);
    // an empty or missing order is the whole default
    expect(parseDayCards(JSON.stringify({ hidden: ['more'] }))).toEqual({ order: [...DEFAULT_ORDER], hidden: ['more'] });
  });
  it('every card is in the order exactly once, whatever was stored', () => {
    const got = parseDayCards(JSON.stringify({ order: ['weight', 'weight', 'zzz'], hidden: [] }));
    expect([...got.order].sort()).toEqual([...CARD_IDS].sort());
  });
});

describe('Day cards: move, toggle, reset', () => {
  it('moves one step and stays put at the ends', () => {
    const o = [...DEFAULT_ORDER];
    expect(moveCard(o, 'more', 'up')).toEqual(['water', 'more', 'weight', 'copyDay']);
    expect(moveCard(o, 'weight', 'down')).toEqual(['water', 'more', 'weight', 'copyDay']);
    expect(moveCard(o, 'water', 'up')).toEqual(o);
    expect(moveCard(o, 'copyDay', 'down')).toEqual(o);
    expect(moveCard(o, 'copyDay', 'up')).toEqual(['water', 'weight', 'copyDay', 'more']);
  });
  it('does not change the list it was given', () => {
    const o = [...DEFAULT_ORDER];
    moveCard(o, 'more', 'up');
    expect(o).toEqual([...DEFAULT_ORDER]);
  });
  it('toggles hidden on and off', () => {
    const once = toggleHidden([], 'water');
    expect(once).toEqual(['water']);
    expect(toggleHidden(once, 'water')).toEqual([]);
    expect(toggleHidden(['water'], 'more')).toEqual(['water', 'more']);
  });
  it('the default is a fresh copy each time (reset cannot share state)', () => {
    const a = defaultCards();
    a.order.reverse();
    a.hidden.push('water');
    expect(defaultCards()).toEqual({ order: [...DEFAULT_ORDER], hidden: [] });
  });
  it('round trip', () => {
    const c = { order: moveCard(DEFAULT_ORDER, 'copyDay', 'up'), hidden: toggleHidden([], 'more') };
    expect(parseDayCards(serializeDayCards(c))).toEqual(c);
  });
});
