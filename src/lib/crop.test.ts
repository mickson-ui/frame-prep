import { describe, expect, it } from 'vitest';
import { cropRect, normalizeCrop, outputSize, maxZoom, DEFAULT_CROP, type Aspect } from './crop';

describe('cropRect', () => {
  it('original at zoom 1 is the whole image', () => {
    expect(cropRect(DEFAULT_CROP, 1170, 2532)).toEqual({ x: 0, y: 0, w: 1170, h: 2532 });
  });
  it('16:9 on a portrait uses full width, centred', () => {
    const r = cropRect({ ...DEFAULT_CROP, aspect: '16:9' }, 1170, 2532);
    expect(r).toEqual({ x: 0, y: Math.round((2532 - 658) / 2), w: 1170, h: 658 });
  });
  it('9:16 on a wide image uses full height', () => {
    const r = cropRect({ ...DEFAULT_CROP, aspect: '9:16' }, 3200, 1400);
    expect(r.h).toBe(1400);
    expect(r.w).toBe(788);
  });
  it('keeps rect inside image for any centre / zoom', () => {
    const aspects: Aspect[] = ['original', '16:9', '4:3', '1:1', '9:16'];
    for (const a of aspects)
      for (const z of [1, 1.7, 4, 50])
        for (const c of [-1, 0, 0.3, 0.5, 1, 2]) {
          const r = cropRect({ aspect: a, zoom: z, cx: c, cy: 1 - c }, 1601, 999);
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.y).toBeGreaterThanOrEqual(0);
          expect(r.x + r.w).toBeLessThanOrEqual(1601);
          expect(r.y + r.h).toBeLessThanOrEqual(999);
          expect(Number.isInteger(r.x + r.y + r.w + r.h)).toBe(true);
        }
  });
  it('zoom 2 halves the crop', () => {
    expect(cropRect({ aspect: '1:1', zoom: 2, cx: 0.5, cy: 0.5 }, 1000, 1000)).toEqual({ x: 250, y: 250, w: 500, h: 500 });
  });
  it('caps zoom', () => {
    expect(maxZoom('1:1', 96, 96)).toBe(2);
    expect(cropRect({ aspect: '1:1', zoom: 99, cx: 0.5, cy: 0.5 }, 96, 96).w).toBe(48);
  });
});

describe('normalizeCrop', () => {
  it('clamps centre to the pan range', () => {
    const n = normalizeCrop({ aspect: '1:1', zoom: 2, cx: 0, cy: 5 }, 1000, 1000);
    expect(n.cx).toBeCloseTo(0.25);
    expect(n.cy).toBeCloseTo(0.75);
  });
});

describe('outputSize', () => {
  it('never upscales', () => {
    expect(outputSize({ x: 0, y: 0, w: 600, h: 400 }, 1600)).toEqual({ w: 600, h: 400, limitedBy: 'source' });
  });
  it('scales down to max width keeping ratio', () => {
    expect(outputSize({ x: 0, y: 0, w: 3200, h: 1800 }, 1600)).toEqual({ w: 1600, h: 900, limitedBy: 'max-width' });
  });
});

import { clampDisplayWidth, sharpnessMessage } from './display';
describe('sharpnessMessage', () => {
  it('matches the requested wording', () => {
    expect(sharpnessMessage(375, 350).text).toBe('375 px image shown at 350 px. Sharp at 1×, below 2×.');
    expect(sharpnessMessage(375, 1200)).toEqual({ text: '375 px image shown at 1,200 px. This image will look soft at this size.', soft: true });
    expect(sharpnessMessage(2400, 1200).text).toBe('2,400 px image shown at 1,200 px. Sharp at 1× and 2×.');
    expect(sharpnessMessage(350, 350).soft).toBe(false);
  });
  it('clamps display width to the column', () => {
    expect(clampDisplayWidth('desktop', 5000)).toBe(1200);
    expect(clampDisplayWidth('phone', 1200)).toBe(350);
    expect(clampDisplayWidth('desktop', 10)).toBe(80);
  });
});

it('retains a custom ratio through crop normalization without stretching', () => {
  const crop = normalizeCrop({ ...DEFAULT_CROP, customRatio: 1 }, 1000, 600);
  expect(cropRect(crop, 1000, 600)).toEqual({ x: 200, y: 0, w: 600, h: 600 });
  const fractional = cropRect(normalizeCrop({ ...DEFAULT_CROP, customRatio: 791 / 419 }, 601, 401), 601, 401);
  expect(fractional.w / fractional.h).toBeCloseTo(791 / 419, 10);
});
