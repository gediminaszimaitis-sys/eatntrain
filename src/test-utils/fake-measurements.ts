import { MeasurementsError, type MeasurementsApi, type LogMeasurement } from '@/data/measurements';
import type { Measurement, MeasurementKind } from '@/domain/measurements';

let counter = 0;
/** A record as the database would hold it. */
export function measurement(kind: MeasurementKind, amount: number, localDate: string, over: Partial<Measurement> = {}): Measurement {
  counter += 1;
  return { id: `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`, kind, amount, localDate, measuredAt: `${localDate}T08:00:00.000Z`, clientId: `client-${counter}`, source: 'manual', ...over };
}

/**
 * An in-memory MeasurementsApi that behaves like the database: `log` with a known client id gives that record back, deleting hides a record from
 * `list`, bringing it back shows it again. Every call is a jest mock, so a test can make the next one fail.
 */
export function fakeMeasurements(initial: Measurement[] = []) {
  const rows = initial.map((m) => ({ ...m, deleted: false }));
  const api = {
    list: jest.fn(async (kind: MeasurementKind, from: string, to: string) =>
      rows.filter((r) => !r.deleted && r.kind === kind && r.localDate >= from && r.localDate <= to).map(({ deleted: _deleted, ...m }) => m),
    ),
    log: jest.fn(async (input: LogMeasurement) => {
      const old = rows.find((r) => r.clientId === input.clientId);
      if (old) {
        const { deleted: _deleted, ...m } = old;
        return m;
      }
      const m = measurement(input.kind, input.amount, input.localDate, { clientId: input.clientId, measuredAt: new Date().toISOString() });
      rows.push({ ...m, deleted: false });
      return m;
    }),
    setDeleted: jest.fn(async (id: string, deleted: boolean) => {
      const r = rows.find((x) => x.id === id);
      if (!r) throw new MeasurementsError('failed');
      r.deleted = deleted;
    }),
  } satisfies MeasurementsApi;
  return { api, rows };
}
