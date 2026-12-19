// Reads barcodes from pictures with zxing-wasm (the reader build only). The WASM file is served from OUR site (/zxing/...), never from a
// CDN: scripts/build-web.mjs copies it from node_modules into the build. Loaded only when the scanner is opened.
export type Decoder = {
  /** Loads the reader (the WASM file). Rejects when it cannot be loaded; a later call tries again. */
  ready(): Promise<void>;
  /** Texts of the barcodes found in a camera frame. */
  decodeFrame(image: ImageData): Promise<string[]>;
  /** Texts of the barcodes found in a photo (a file the person took or chose). Rejects when the file is not an image. */
  decodeBlob(blob: Blob): Promise<string[]>;
};

export const ZXING_WASM_URL = '/zxing/zxing_reader.wasm';
const FORMATS = ['EAN-13', 'EAN-8', 'UPC-A'] as const;

type Reader = typeof import('zxing-wasm/reader');
let loading: Promise<Reader> | null = null;

function load(): Promise<Reader> {
  if (!loading) {
    loading = import('zxing-wasm/reader').then(async (m) => {
      await m.prepareZXingModule({
        overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? ZXING_WASM_URL : prefix + path) },
        fireImmediately: true,
      });
      return m;
    });
    // a failed load (no network, file missing) may be tried again
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

const texts = (results: { text: string; isValid: boolean }[]) => results.filter((r) => r.isValid).map((r) => r.text);

export const zxingDecoder: Decoder = {
  async ready() {
    await load();
  },
  async decodeFrame(image) {
    const m = await load();
    return texts(await m.readBarcodes(image, { formats: [...FORMATS], maxNumberOfSymbols: 1, tryHarder: true }));
  },
  async decodeBlob(blob) {
    const m = await load();
    const options = { formats: [...FORMATS], maxNumberOfSymbols: 1, tryHarder: true, tryRotate: true, tryDownscale: true } as const;
    // The browser opens the picture (it knows HEIC / WebP / the phone's rotation); it is shrunk to a size the reader handles quickly.
    const image = await pictureData(blob);
    return texts(await m.readBarcodes(image ?? blob, { ...options, formats: [...FORMATS] }));
  },
};

const MAX_SIDE = 1800;

/** The picture as pixels, at most MAX_SIDE on the long side; null when the browser cannot open it (the reader then tries the file itself). */
async function pictureData(blob: Blob): Promise<ImageData | null> {
  try {
    if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return null;
  }
}
