import { describe, expect, it } from 'vitest';
import { buildExportNames, slugify } from './names';

describe('names', () => {
  it('slugifies', () => {
    expect(slugify('Checkout Flow — Final (v2).PNG')).toBe('checkout-flow-final-v2');
    expect(slugify('....png')).toBe('image');
    expect(slugify('Café.jpg')).toBe('cafe');
  });
  it('de-duplicates collisions case-insensitively', () => {
    const m = buildExportNames([
      { id: 'a', name: 'screen.png', aspect: '16:9', w: 1600, h: 900 },
      { id: 'b', name: 'Screen.png', aspect: '16:9', w: 1600, h: 900 },
      { id: 'c', name: 'screen.jpg', aspect: '16:9', w: 1600, h: 900 },
      { id: 'd', name: 'screen.png', aspect: '1:1', w: 900, h: 900 },
    ]);
    expect([...m.values()]).toEqual([
      'screen_16x9_1600x900.webp',
      'screen-2_16x9_1600x900.webp',
      'screen-3_16x9_1600x900.webp',
      'screen_1x1_900x900.webp',
    ]);
  });
});
