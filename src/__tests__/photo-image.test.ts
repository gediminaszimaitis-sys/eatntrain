import { exifOrientation, fitSize, isJpeg, jpegMetadata, MAX_SIDE } from '@/domain/photo-image';

/** A tiny JPEG skeleton: start, optional segments, the pixel data marker, end. Enough to test how the segments are read. */
const seg = (marker: number, payload: number[]) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const jpeg = (...segments: number[][]) => Uint8Array.from([0xff, 0xd8, ...segments.flat(), 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);
// EXIF with one entry: orientation 6 (the phone was turned), big-endian
const exif = (orientation: number) => seg(0xe1, [...ascii('Exif'), 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);

describe('the size of the sent photo', () => {
  it('the longest side is at most 1280 px, the shape stays, small photos are not enlarged', () => {
    expect(MAX_SIDE).toBe(1280);
    expect(fitSize(4032, 3024)).toEqual({ width: 1280, height: 960 });
    expect(fitSize(3024, 4032)).toEqual({ width: 960, height: 1280 });
    expect(fitSize(8000, 100)).toEqual({ width: 1280, height: 16 });
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitSize(0, 10)).toEqual({ width: 0, height: 0 });
  });
});

describe('what a JPEG still carries', () => {
  it('finds EXIF (place, time, camera), XMP, comments and other add-ons', () => {
    expect(jpegMetadata(jpeg(exif(6)))).toEqual(['exif']);
    expect(jpegMetadata(jpeg(seg(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x/>'))))).toEqual(['xmp']);
    expect(jpegMetadata(jpeg(seg(0xfe, ascii('hello')), seg(0xed, [1, 2, 3])))).toEqual(['comment', 'iptc']);
    expect(jpegMetadata(jpeg(seg(0xe2, ascii('ICC_PROFILE\0\x01\x01'))))).toEqual(['icc']);
  });
  it('a clean picture has none; a text file is not a picture', () => {
    expect(jpegMetadata(jpeg(seg(0xe0, ascii('JFIF\0\x01\x01\0\0\x01\0\x01\0\0'))))).toEqual([]);
    expect(jpegMetadata(jpeg())).toEqual([]);
    expect(isJpeg(new Uint8Array([1, 2, 3, 4]))).toBe(false);
    expect(jpegMetadata(new Uint8Array([1, 2, 3, 4]))).toEqual([]);
  });
  it('reads the rotation of the phone', () => {
    expect(exifOrientation(jpeg(exif(6)))).toBe(6);
    expect(exifOrientation(jpeg(exif(1)))).toBe(1);
    expect(exifOrientation(jpeg())).toBeNull();
  });
});

describe('label photo size', () => {
  it('a label is sent bigger than a plate (about 2000 px) and steps down only to the plate size', () => {
    const { LABEL_SIDES, MAX_SIDE } = jest.requireActual('@/domain/photo-image') as typeof import('@/domain/photo-image');
    expect(LABEL_SIDES[0]).toBe(2000);
    expect([...LABEL_SIDES]).toEqual([...LABEL_SIDES].sort((a, b) => b - a));
    expect(LABEL_SIDES[LABEL_SIDES.length - 1]).toBe(MAX_SIDE);
  });
});
