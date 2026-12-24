import { assembleCopy, chunks, COPY_FORMAT, COPY_TABLES, copyFileName, countRows, distinctValues, serializeCopy, missingTables, totalRows, type CopyParts } from '@/domain/json-copy';

const parts = (over: Partial<CopyParts> = {}): CopyParts => ({
  log_entries: [{ id: 'e1', user_id: 'u', off_food_id: null }, { id: 'e2', user_id: 'u', off_food_id: 'o1' }],
  foods: [{ id: 'f1' }],
  portions: [],
  recipes: [],
  recipe_items: [],
  targets: [{ id: 't1' }],
  profiles: [{ user_id: 'u' }],
  ai_usage: [],
  off_foods: [{ id: 'o1' }],
  off_calls: [{ slot: 1, barcode: 'must-not-leak' }], // never goes into the file
  measurements: [{ id: 'm1', user_id: 'u', kind: 'weight', amount: 82400 }],
  reference_food_map: [{ id: 'r1', source: 'usda', source_id: '1' }],
  ...over,
});

describe('the one-file copy (G7): format of scripts/json-copy-export.sql', () => {
  it('has the format key, the eleven tables and the USDA map; off_calls is always empty', () => {
    const copy = assembleCopy(parts());
    expect(copy.format).toBe(COPY_FORMAT);
    expect(COPY_FORMAT).toBe('eatntrain-json-copy-1');
    expect(Object.keys(copy).sort()).toEqual(['format', ...COPY_TABLES, 'reference_food_map'].sort());
    expect(copy.off_calls).toEqual([]);
    expect(copy.reference_food_map).toEqual([{ id: 'r1', source: 'usda', source_id: '1' }]);
  });
  it('a table that was not read (the optional mechanism) has NO key in the file, not an empty list; the others keep theirs', () => {
    const { measurements: _omit, ...rest } = parts();
    const copy = assembleCopy(rest as CopyParts);
    expect('measurements' in copy).toBe(false);
    expect(missingTables(copy)).toEqual(['measurements']);
    expect(countRows(copy).measurements).toBe(0);
    expect(missingTables(assembleCopy(parts()))).toEqual([]);
    expect(missingTables(assembleCopy(parts({ measurements: [] })))).toEqual([]); // an existing but empty table is not "missing"
  });
  it('keeps every row exactly as given (values are not rounded, nulls stay null, never 0)', () => {
    const row = { id: 'e1', kcal: null, grams: 150.5, protein_g: '12.3', deleted_at: null };
    const copy = JSON.parse(serializeCopy(assembleCopy(parts({ log_entries: [row] }))));
    expect(copy.log_entries).toEqual([row]);
  });
  it('counts rows per table; an empty account is all zeros; the sum is the total', () => {
    const counts = countRows(assembleCopy(parts()));
    expect(counts).toMatchObject({ log_entries: 2, foods: 1, portions: 0, targets: 1, profiles: 1, off_foods: 1, off_calls: 0, measurements: 1 });
    expect(totalRows(counts)).toBe(7);
    const empty = countRows(assembleCopy(parts({ log_entries: [], foods: [], targets: [], profiles: [], off_foods: [], measurements: [], reference_food_map: [] })));
    expect(totalRows(empty)).toBe(0);
    expect(Object.keys(empty)).toEqual([...COPY_TABLES]);
  });
});

describe('the file name', () => {
  it('has the LOCAL day (Europe/Vilnius), not the UTC day', () => {
    expect(copyFileName(new Date('2026-12-24T10:00:00Z'))).toBe('eatntrain-kopija-2026-12-24.json');
    expect(copyFileName(new Date('2026-12-23T22:30:00Z'))).toBe('eatntrain-kopija-2026-12-24.json'); // 00:30 in Vilnius (winter, UTC+2)
    expect(copyFileName(new Date('2026-07-01T21:30:00Z'))).toBe('eatntrain-kopija-2026-07-02.json'); // 00:30 in Vilnius (summer, UTC+3)
    expect(copyFileName(new Date('2026-12-24T21:59:00Z'))).toBe('eatntrain-kopija-2026-12-24.json');
  });
});

describe('helpers', () => {
  it('distinctValues: unique, not empty, only strings', () => {
    expect(distinctValues([{ a: 'x' }, { a: 'x' }, { a: null }, { a: '' }, { a: 3 }, {}, { a: 'y' }], 'a')).toEqual(['x', 'y']);
  });
  it('chunks splits in parts of at most the size; nothing gives no parts', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks([], 100)).toEqual([]);
  });
});
