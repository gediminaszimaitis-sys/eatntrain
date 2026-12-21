import { createDiaryApi, DiaryError, type DiaryClient } from '@/data/diary';

const ENTRY_ROW = {
  id: 'n1', client_id: 'x1', batch_id: 'b1', local_date: '2026-12-16', meal: 'pietus', name: 'Kopija', reference_food_id: null, confidence: 'unclear',
  note: null, grams: null, portion_label: null, portion_count: null, kcal: '650', protein_g: '30', fat_g: null, carbs_g: null, fiber_g: null, sugar_g: null,
  sat_fat_g: null, salt_g: null, deleted_at: null,
};

function fake(reply: { data?: unknown; error?: { message?: string; code?: string; details?: string } | null; status?: number } | Error) {
  const calls: { name: string; args: unknown }[] = [];
  const result = () => (reply instanceof Error ? Promise.reject(reply) : Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null, status: reply.status }));
  const client = { rpc: (name: string, args?: unknown) => (calls.push({ name, args }), result()) } as unknown as DiaryClient;
  return { client, calls };
}

describe('copy_preview / copy_entries calls', () => {
  it('copy_entries sends the batch, the ids, the day and the meal (null = each entry keeps its own) and reads the copies back with their sums', async () => {
    const { client, calls } = fake({ data: [ENTRY_ROW] });
    const out = await createDiaryApi(client).copyEntries({ batchId: 'b1', sourceIds: ['s1'], localDate: '2026-12-16', meal: null });
    expect(calls).toEqual([{ name: 'copy_entries', args: { p_batch_id: 'b1', p_source_ids: ['s1'], p_local_date: '2026-12-16', p_meal: null } }]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ name: 'Kopija', kcal: 650, protein: 30, fat: null, grams: null }); // no grams: the sums stay, nothing becomes 0
  });
  it('a meal is sent as it is', async () => {
    const { client, calls } = fake({ data: [] });
    await createDiaryApi(client).copyEntries({ batchId: 'b', sourceIds: ['s1', 's2'], localDate: '2027-01-05', meal: 'vakariene' });
    expect(calls[0].args).toMatchObject({ p_meal: 'vakariene', p_local_date: '2027-01-05' });
  });
  it('preview tells which entries can be copied and which lose the link to their product', async () => {
    const { client, calls } = fake({ data: [{ source_id: 'a', can_copy: true, link_cut: true }, { source_id: 'b', can_copy: false, link_cut: false }] });
    const rows = await createDiaryApi(client).copyPreview(['a', 'b']);
    expect(calls[0]).toEqual({ name: 'copy_preview', args: { p_source_ids: ['a', 'b'] } });
    expect(rows).toEqual([{ sourceId: 'a', canCopy: true, linkCut: true }, { sourceId: 'b', canCopy: false, linkCut: false }]);
  });
  it('source_not_found is its own reason (an entry is gone); other failures are plain', async () => {
    const gone = fake({ error: { message: 'source_not_found', code: 'PT404' } });
    await expect(createDiaryApi(gone.client).copyEntries({ batchId: 'b', sourceIds: ['s'], localDate: '2026-12-16', meal: null })).rejects.toMatchObject({ kind: 'failed', reason: 'source_not_found' });
    const conflict = fake({ error: { message: 'client_id_conflict', code: 'PT409' } });
    await expect(createDiaryApi(conflict.client).copyEntries({ batchId: 'b', sourceIds: ['s'], localDate: '2026-12-16', meal: null })).rejects.toMatchObject({ kind: 'conflict' });
    const offline = fake(new TypeError('Failed to fetch'));
    await expect(createDiaryApi(offline.client).copyEntries({ batchId: 'b', sourceIds: ['s'], localDate: '2026-12-16', meal: null })).rejects.toBeInstanceOf(DiaryError);
    await expect(createDiaryApi(offline.client).copyPreview(['s'])).rejects.toMatchObject({ kind: 'offline' });
  });
});
