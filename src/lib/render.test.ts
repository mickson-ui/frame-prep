import { describe, expect, it } from 'vitest';
import { exactOutput, exactSourceRect } from './crop';
import { encodeJPEG, sizeChange, stripJpegExif } from './render';

describe('sizeChange', () => {
  it('reports savings and growth from real bytes', () => {
    expect(sizeChange(1000, 400)).toEqual({ text: '60% smaller', bigger: false });
    expect(sizeChange(1000, 1250)).toEqual({ text: '25% bigger', bigger: true });
    expect(sizeChange(1000, 1004)).toEqual({ text: '<1% bigger', bigger: true });
    expect(sizeChange(1000, 1000)).toEqual({ text: 'same size', bigger: false });
  });
});

describe('Reel Cover exact size', () => {
  it('trims the integer crop to exactly 9:16, never stretching', () => {
    const src = exactSourceRect({ x: 0, y: 0, w: 563, h: 1000 }, 1080, 1920);
    expect(src.w / src.h).toBeCloseTo(9 / 16, 10);
    expect(src.w).toBeLessThanOrEqual(563);
    expect(src.h).toBeLessThanOrEqual(1000);
  });
  it('flags enlargement only when the crop is smaller than 1080 × 1920', () => {
    expect(exactOutput({ x: 0, y: 0, w: 1170, h: 2080 }, 1080, 1920).upscale).toBeNull();
    expect(exactOutput({ x: 0, y: 0, w: 1080, h: 1920 }, 1080, 1920).upscale).toBeNull();
    expect(exactOutput({ x: 0, y: 0, w: 375, h: 667 }, 1080, 1920).upscale).toBeCloseTo(1080 / 375, 2);
  });
});

describe('JPEG export metadata', () => {
  const soi = [0xff, 0xd8];
  const jfif = [0xff, 0xe0, 0, 4, 0x4a, 0x46];
  const icc = [0xff, 0xe2, 0, 5, 0x49, 0x43, 0x43];
  const xmp = [0xff, 0xe1, 0, 5, 0x58, 0x4d, 0x50];
  const exif = [0xff, 0xe1, 0, 10, 0x45, 0x78, 0x69, 0x66, 0, 0, 1, 2];
  const scan = [0xff, 0xda, 0, 2, 1, 0xff, 0, 0xe1, 3, 0xff, 0xd9];
  const jpeg = (...parts: number[][]) => new Blob([Uint8Array.from(parts.flat())], { type: 'image/jpeg' });

  it('removes all EXIF APP1 headers from canvas JPG output without altering other bytes', async () => {
    const input = jpeg(soi, jfif, exif, icc, xmp, exif, scan);
    const canvas = { toBlob: (callback: BlobCallback) => callback(input) } as HTMLCanvasElement;
    const { blob, encoder } = await encodeJPEG(canvas, 0.82);
    expect(encoder).toBe('native');
    expect(blob.type).toBe('image/jpeg');
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([...soi, ...jfif, ...icc, ...xmp, ...scan]);
  });

  it('leaves already clean JPGs unchanged', async () => {
    const input = jpeg(soi, jfif, icc, scan);
    expect(await stripJpegExif(input)).toBe(input);
  });

  it('rejects a truncated header instead of returning a partially scrubbed file', async () => {
    await expect(stripJpegExif(jpeg(soi, [0xff, 0xe1, 0, 24, 0x45]))).rejects.toThrow('invalid JPEG header');
  });
});
