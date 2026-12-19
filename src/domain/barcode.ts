// Barcodes (R3): reading what a scanner or a person gives us, checking it, and deciding whether it names a product for good.
// No React, no Supabase. Rules (GS1 General Specifications, as checked by the owner):
//  - EAN-13 (13 digits), EAN-8 (8) and UPC-A (12); the last digit is a check digit that must fit.
//  - A UPC-A code is an EAN-13 code with a 0 in front, so it is STORED as 13 digits (the same product never has two spellings).
//    The format that was read is kept in the result (`format`), because the "internal code" rules differ by format.
//  - Codes for in-store / variable-weight use are not a product's permanent code (a scale prints a new one for every pack):
//      EAN-13 starting 02, 04 or 2;   UPC-A starting 2 or 4 (the same codes once the 0 is put in front: 02.., 04..);   EAN-8 starting 0 or 2.
//    They are never looked up, never saved with a product.

export type BarcodeFormat = 'ean8' | 'ean13' | 'upca';

export type BarcodeProblem = 'empty' | 'not-digits' | 'length' | 'check-digit';

export type BarcodeParsed =
  | {
      ok: true;
      /** What is stored and looked up: EAN-8 as 8 digits, EAN-13 and UPC-A as 13 digits. */
      code: string;
      /** The format that was read (UPC-A stays "upca" although it is stored with a 0 in front). */
      format: BarcodeFormat;
      /** 'internal': in-store / variable-weight code, not a permanent product code. */
      kind: 'product' | 'internal';
    }
  | { ok: false; problem: BarcodeProblem };

/** GS1 check digit of the digits before the last one (weights 3, 1, 3, ... counted from the right). */
export function checkDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const digit = body.charCodeAt(body.length - 1 - i) - 48;
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

const FORMAT_BY_LENGTH: Record<number, BarcodeFormat> = { 8: 'ean8', 12: 'upca', 13: 'ean13' };

function isInternal(format: BarcodeFormat, digits: string): boolean {
  switch (format) {
    case 'ean13':
      return digits.startsWith('02') || digits.startsWith('04') || digits.startsWith('2');
    case 'upca':
      return digits.startsWith('2') || digits.startsWith('4');
    case 'ean8':
      return digits.startsWith('0') || digits.startsWith('2');
  }
}

/** Reads a barcode as typed or scanned: spaces and hyphens are ignored, nothing else is "fixed". */
export function parseBarcode(raw: unknown): BarcodeParsed {
  if (typeof raw !== 'string') return { ok: false, problem: 'empty' };
  const text = raw.replace(/[\s\u00a0-]/g, '');
  if (text === '') return { ok: false, problem: 'empty' };
  if (!/^[0-9]+$/.test(text)) return { ok: false, problem: 'not-digits' };
  const format = FORMAT_BY_LENGTH[text.length];
  if (!format) return { ok: false, problem: 'length' };
  if (checkDigit(text.slice(0, -1)) !== text.charCodeAt(text.length - 1) - 48) return { ok: false, problem: 'check-digit' };
  return { ok: true, code: format === 'upca' ? `0${text}` : text, format, kind: isInternal(format, text) ? 'internal' : 'product' };
}

/** The code a product may be saved or looked up with; null for anything that is wrong or is an in-store code. */
export function productCode(raw: unknown): string | null {
  const p = parseBarcode(raw);
  return p.ok && p.kind === 'product' ? p.code : null;
}

/** For the screen: groups the digits the way they are printed (13: 1-6-6, 8: 4-4); only for showing, never for storing. */
export function showBarcode(code: string): string {
  if (/^\d{13}$/.test(code)) return `${code.slice(0, 1)} ${code.slice(1, 7)} ${code.slice(7)}`;
  if (/^\d{8}$/.test(code)) return `${code.slice(0, 4)} ${code.slice(4)}`;
  return code;
}
