// Units of the Apple Health import: pure functions, no outside world.
// Weight (mass units only) -> whole GRAMS. Water (volume units only) -> whole MILLILITRES. There is no density: a mass unit for water
// (or a volume unit for weight) is a bad unit, never converted. Rounding: half up, on the converted value.
export type Kind = 'weight' | 'water';

/** How many grams / millilitres one unit is. */
const WEIGHT_UNITS: Record<string, number> = {
  kg: 1000, kilogram: 1000, kilograms: 1000,
  lb: 453.59237, lbs: 453.59237, pound: 453.59237, pounds: 453.59237,
  g: 1, gram: 1, grams: 1,
};
const WATER_UNITS: Record<string, number> = {
  ml: 1, milliliter: 1, milliliters: 1, millilitre: 1, millilitres: 1,
  l: 1000, liter: 1000, liters: 1000, litre: 1000, litres: 1000,
  'fl oz': 29.5735295625, floz: 29.5735295625, 'fluid ounce': 29.5735295625, 'fluid ounces': 29.5735295625, // US fluid ounce
};

/** Accepted range of one record AFTER conversion (the same limits as the table `measurements`). */
export const RANGE: Record<Kind, { min: number; max: number }> = {
  weight: { min: 20_000, max: 400_000 },
  water: { min: 1, max: 5_000 },
};

/** "Fl. Oz." -> "fl oz": lower case, dots removed, spaces collapsed. */
const cleanUnit = (u: string): string => u.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();

/** The factor of a unit for this kind, or null when the unit is unknown or belongs to the other kind. */
export function unitFactor(kind: Kind, unit: unknown): number | null {
  if (typeof unit !== 'string') return null;
  const table = kind === 'weight' ? WEIGHT_UNITS : WATER_UNITS;
  const key = cleanUnit(unit);
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : null;
}

/**
 * A number from a Shortcut: a finite positive number, or a string of digits with ONE decimal separator (comma or dot): "84,3", " 84.3 ".
 * Negative, zero, empty, exponents, thousands separators ("1,000.5") and anything else are refused (null).
 */
export function parseValue(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : null;
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, '');
  if (!/^\d+([.,]\d+)?$/.test(s)) return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Half up. The product is first rounded to 6 decimals so that 84.3005 kg (= 84300.49999999999 in floating point) is 84301 g, as written. */
export const roundHalfUp = (x: number): number => Math.floor(Number(x.toFixed(6)) + 0.5);

export type Converted = { ok: true; amount: number } | { ok: false; reason: 'bad_unit' | 'bad_value' | 'out_of_range' };

/** value + unit -> whole grams (weight) or millilitres (water), checked against the table's range. */
export function convert(kind: Kind, value: unknown, unit: unknown): Converted {
  const factor = unitFactor(kind, unit);
  if (factor === null) return { ok: false, reason: 'bad_unit' };
  const v = parseValue(value);
  if (v === null) return { ok: false, reason: 'bad_value' };
  const product = v * factor;
  if (!Number.isFinite(product)) return { ok: false, reason: 'bad_value' };
  const amount = roundHalfUp(product);
  if (amount < RANGE[kind].min || amount > RANGE[kind].max) return { ok: false, reason: 'out_of_range' };
  return { ok: true, amount };
}

/**
 * An ISO 8601 moment WITH an offset or Z ("2026-12-25T08:30:00+02:00", "...Z", "+0200", "+02"; a space may stand for the T).
 * Returns the UTC moment as "YYYY-MM-DDTHH:MM:SSZ", rounded DOWN to the whole second (fractions of a second are cut off, not rounded),
 * and the Unix seconds. A moment without any zone is refused: it would be guessed, and the day depends on it.
 */
export function parseMoment(raw: unknown): { iso: string; seconds: number } | null {
  if (typeof raw !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(\.\d+)?(Z|[+-]\d{2}(?::?\d{2})?)$/i.exec(raw.trim());
  if (!m) return null;
  const [, day, time, fraction, zoneRaw] = m;
  const zone = zoneRaw.toUpperCase() === 'Z' ? 'Z' : zoneRaw.length === 3 ? `${zoneRaw}:00` : zoneRaw.length === 5 ? `${zoneRaw.slice(0, 3)}:${zoneRaw.slice(3)}` : zoneRaw;
  const fixedTime = time.length === 5 ? `${time}:00` : time;
  const ms = Date.parse(`${day}T${fixedTime}${fraction ?? ''}${zone}`);
  if (!Number.isFinite(ms)) return null;
  // Date.parse accepts day 31 of a 30-day month in some engines: make sure the day written is the day read
  const dayCheck = new Date(Date.parse(`${day}T00:00:00Z`));
  if (!Number.isFinite(dayCheck.getTime()) || dayCheck.toISOString().slice(0, 10) !== day) return null;
  const seconds = Math.floor(ms / 1000);
  return { iso: new Date(seconds * 1000).toISOString().replace('.000Z', 'Z'), seconds };
}
