// Gets the photo ready to send, in the browser: opens it (with the phone's rotation applied), draws it smaller on a canvas
// and saves it again as a JPEG. Drawing again keeps only the pixels, so EXIF, the place (GPS), the time and the camera
// name are gone for good. The original file is never sent and never kept.
import { FIXED_COLORS } from '@/theme/tokens';
import { fitSize, JPEG_QUALITY, LABEL_SIDES, MAX_INPUT_BYTES, MAX_OUTPUT_BYTES, MAX_SIDE } from '@/domain/photo-image';

export type PrepareErrorKind = 'too_big' | 'unreadable' | 'unsupported';
export class PrepareError extends Error {
  constructor(readonly kind: PrepareErrorKind) {
    super(kind);
    this.name = 'PrepareError';
  }
}

export type PreparedImage = { base64: string; mediaType: 'image/jpeg'; width: number; height: number; bytes: number; dataUrl: string };

type Source = { width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void };

/** A phone photo opened as the person sees it: turned the right way up. HEIC works where the browser itself can open it (Safari). */
async function open(file: Blob): Promise<Source> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { width: bmp.width, height: bmp.height, draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h), close: () => bmp.close() };
    } catch {
      // some browsers do not know the option or the format: try the plain picture element below
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((ok, no) => {
      img.onload = () => ok();
      img.onerror = () => no(new Error('decode'));
      img.src = url;
    });
    // a picture element is turned the right way up by the browser (image-orientation: from-image is the default)
    return { width: img.naturalWidth, height: img.naturalHeight, draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h), close: () => undefined };
  } catch {
    throw new PrepareError('unreadable');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', quality));

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(new Error('read'));
    r.readAsDataURL(blob);
  });
}

/** A label photo: as big as the size limit allows, starting from 2000 px. Metadata is removed the same way as for a plate. */
export async function prepareLabelImage(file: Blob): Promise<PreparedImage> {
  for (let i = 0; i < LABEL_SIDES.length; i++) {
    try {
      return await prepareImage(file, LABEL_SIDES[i]);
    } catch (e) {
      if (!(e instanceof PrepareError) || e.kind !== 'too_big' || i === LABEL_SIDES.length - 1) throw e;
    }
  }
  throw new PrepareError('too_big');
}

export async function prepareImage(file: Blob, maxSide = MAX_SIDE): Promise<PreparedImage> {
  if (file.size > MAX_INPUT_BYTES) throw new PrepareError('too_big');
  if (file.size === 0) throw new PrepareError('unreadable');
  const src = await open(file);
  try {
    const { width, height } = fitSize(src.width, src.height, maxSide);
    if (width === 0) throw new PrepareError('unreadable');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new PrepareError('unsupported');
    ctx.fillStyle = FIXED_COLORS.photoBackground; // a see-through picture (PNG, WebP) gets a white background instead of black
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    src.draw(ctx, width, height);
    let blob: Blob | null = null;
    for (const q of [JPEG_QUALITY, 0.6, 0.45]) {
      blob = await toBlob(canvas, q);
      if (!blob) throw new PrepareError('unsupported');
      if (blob.type !== 'image/jpeg') throw new PrepareError('unsupported');
      if (blob.size <= MAX_OUTPUT_BYTES) break;
    }
    if (!blob || blob.size > MAX_OUTPUT_BYTES) throw new PrepareError('too_big');
    const dataUrl = await readDataUrl(blob);
    return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), mediaType: 'image/jpeg', width, height, bytes: blob.size, dataUrl };
  } finally {
    src.close();
  }
}

/** Opens the phone's camera ("camera") or its photo library ("gallery") and gives the chosen file, or null when nothing was chosen. */
export function pickPhoto(source: 'camera' | 'gallery'): Promise<File | null> {
  return new Promise((done) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (source === 'camera') input.setAttribute('capture', 'environment');
    input.style.cssText = 'position:fixed;left:-1000px;top:0;opacity:0';
    let settled = false;
    const finish = (f: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      done(f);
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}
