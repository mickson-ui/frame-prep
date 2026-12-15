import { describe, expect, it } from 'vitest';
import { exactOutput, exactSourceRect } from './crop';
import { sizeChange } from './render';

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
