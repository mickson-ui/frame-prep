import { describe, expect, it } from 'vitest';
import { buildExportNames, slugify, zipName } from './names';
import { applyPreset, isEdited } from './presets';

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
    ], 'webp');
    expect([...m.values()]).toEqual([
      'screen_16x9_1600x900.webp',
      'screen-2_16x9_1600x900.webp',
      'screen-3_16x9_1600x900.webp',
      'screen_1x1_900x900.webp',
    ]);
  });
  it('uses the export format extension', () => {
    const m = buildExportNames([
      { id: 'a', name: 'Cart.png', aspect: 'original', w: 750, h: 1624 },
      { id: 'b', name: 'cart.webp', aspect: 'original', w: 750, h: 1624 },
    ], 'jpg');
    expect([...m.values()]).toEqual(['cart_original_750x1624.jpg', 'cart-2_original_750x1624.jpg']);
  });
  it('names the ZIP after the preset', () => {
    expect(zipName(3, 'WhatsApp', new Date(2026, 11, 15))).toBe('frame-prep_whatsapp_3-images_2026-12-15.zip');
    expect(zipName(1, 'Portfolio', new Date(2026, 0, 2))).toBe('frame-prep_portfolio_1-image_2026-01-02.zip');
  });
});

describe('presets', () => {
  it('one click sets format, size and quality 82', () => {
    expect(applyPreset('whatsapp')).toEqual({ preset: 'whatsapp', format: 'jpeg', maxWidth: 1600, quality: 0.82 });
    expect(applyPreset('portfolio')).toEqual({ preset: 'portfolio', format: 'webp', maxWidth: 1920, quality: 0.82 });
  });
  it('knows when width or quality were adjusted', () => {
    expect(isEdited(applyPreset('whatsapp'))).toBe(false);
    expect(isEdited({ ...applyPreset('whatsapp'), maxWidth: 1200 })).toBe(true);
    expect(isEdited({ ...applyPreset('portfolio'), quality: 0.7 })).toBe(true);
  });
});
