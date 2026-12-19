// Small pure helpers for the photo that is sent: its size, and a check of what a JPEG file still carries.

/** Largest side of the sent photo, in pixels. Enough to recognise a plate, small enough to be fast and cheap. */
export const MAX_SIDE = 1280;
/** A label has small print: it is sent bigger than a plate (about 2000 px), stepping down only as far as the size limit needs. */
export const LABEL_SIDES = [2000, 1700, 1400, 1280] as const;
export const JPEG_QUALITY = 0.8;
/** A file bigger than this is refused before it is even opened (a phone photo is 2 to 12 MB; a video or an archive is not a photo). */
export const MAX_INPUT_BYTES = 40 * 1024 * 1024;
/** What may be sent: the function takes up to 2.5 MB of text, which is about 1.8 MB of picture. */
export const MAX_OUTPUT_BYTES = 1_700_000;

/** The size of the sent photo: the longest side at most `max`, the shape kept, never made bigger. */
export function fitSize(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** True when the bytes start like a JPEG picture. */
export const isJpeg = (b: Uint8Array): boolean => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/**
 * Names of the segments of a JPEG that can carry personal data: EXIF (camera, time, GPS place), XMP, IPTC, comments,
 * ICC profiles. A clean photo has none of them (the picture is drawn again on a canvas and saved anew, which keeps only pixels).
 */
export function jpegMetadata(bytes: Uint8Array): string[] {
  const found: string[] = [];
  if (!isJpeg(bytes)) return found;
  const text = (from: number, len: number) => String.fromCharCode(...bytes.slice(from, from + len));
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) break;
    const marker = bytes[i + 1];
    if (marker === 0xd9 || marker === 0xda) break; // end of picture / start of the pixel data
    if (marker === 0xff) { i += 1; continue; }
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    const start = i + 4;
    if (marker === 0xe1) found.push(text(start, 6).startsWith('Exif') ? 'exif' : text(start, 28).startsWith('http://ns.adobe.com/xap') ? 'xmp' : 'app1');
    else if (marker === 0xed) found.push('iptc');
    else if (marker === 0xfe) found.push('comment');
    else if (marker === 0xe2) found.push(text(start, 11).startsWith('ICC_PROFILE') ? 'icc' : 'app2');
    else if (marker >= 0xe3 && marker <= 0xef) found.push(`app${marker - 0xe0}`);
    i += 2 + len;
  }
  return found;
}

/** The EXIF orientation of a JPEG (1 = as it is, 6 = the phone was turned, ...), or null when there is no EXIF. Used by tests. */
export function exifOrientation(bytes: Uint8Array): number | null {
  if (!isJpeg(bytes)) return null;
  let i = 2;
  while (i + 4 <= bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1];
    if (marker === 0xda || marker === 0xd9) return null;
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker === 0xe1 && String.fromCharCode(...bytes.slice(i + 4, i + 8)) === 'Exif') {
      const t = i + 10; // start of the TIFF header
      const little = bytes[t] === 0x49;
      const u16 = (o: number) => (little ? bytes[t + o] | (bytes[t + o + 1] << 8) : (bytes[t + o] << 8) | bytes[t + o + 1]);
      const u32 = (o: number) => (little ? (u16(o) | (u16(o + 2) << 16)) >>> 0 : ((u16(o) << 16) | u16(o + 2)) >>> 0);
      const ifd = u32(4);
      const n = u16(ifd);
      for (let k = 0; k < n; k++) if (u16(ifd + 2 + k * 12) === 0x0112) return u16(ifd + 2 + k * 12 + 8);
      return null;
    }
    i += 2 + len;
  }
  return null;
}
