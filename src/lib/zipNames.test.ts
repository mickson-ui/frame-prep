import { describe, expect, it } from 'vitest';
import { planZipNames, sequenceNumber, validatePrefix } from './zipNames';
import { assertPlainEntryNames, createZip, ZipEntryNameError } from './zip';

const src = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `id${i}`, defaultName: `shot-${i}_original_10x10.webp` }));

describe('validatePrefix', () => {
  it('accepts letters, digits, hyphens and underscores as typed', () => {
    expect(validatePrefix('bookstore')).toEqual({ ok: true, prefix: 'bookstore' });
    expect(validatePrefix('Book_Store-2026')).toEqual({ ok: true, prefix: 'Book_Store-2026' });
  });
  it('trims, then turns each run of spaces into one hyphen', () => {
    expect(validatePrefix('  my   book  store ')).toEqual({ ok: true, prefix: 'my-book-store' });
  });
  it('rejects empty or space-only input', () => {
    for (const raw of ['', '   ']) {
      const r = validatePrefix(raw);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/Enter a prefix/);
    }
  });
  it('rejects rather than strips anything outside the allowed set', () => {
    for (const raw of ['../etc', 'a/b', 'a\\b', 'C:', 'café', 'x.y', 'tab\there', 'nul\u0000', 'emoji😀', '<b>hi</b>', 'a b', 'ｗｉｄｅ']) {
      const r = validatePrefix(raw);
      expect(r.ok, raw).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/Use only letters A–Z/);
    }
  });
  it('spells out invisible characters in the error', () => {
    const r = validatePrefix('a\tb');
    expect(!r.ok && r.error).toContain('U+0009');
  });
  it('rejects names reserved by Windows for the outer archive', () => {
    for (const raw of ['CON', ' prn ', 'Aux', 'NUL', 'com1', 'LPT9']) {
      expect(validatePrefix(raw)).toMatchObject({ ok: false, error: expect.stringContaining('reserved') });
    }
    expect(validatePrefix('CON assets')).toEqual({ ok: true, prefix: 'CON-assets' });
  });
  it('caps the prefix at 60 characters after trimming', () => {
    expect(validatePrefix('a'.repeat(60)).ok).toBe(true);
    expect(validatePrefix(`  ${'a'.repeat(60)}  `).ok).toBe(true);
    const r = validatePrefix('a'.repeat(61));
    expect(!r.ok && r.error).toMatch(/60 characters or fewer.*61/);
  });
});

describe('planZipNames', () => {
  it('keeps the single-download names in "Keep original names" mode', () => {
    const plan = planZipNames(src(3), { mode: 'original' }, 'webp');
    expect(plan.ok && [...plan.names.values()]).toEqual(src(3).map((s) => s.defaultName));
    expect(plan.ok && plan.archiveName).toBeNull();
  });
  it('numbers in batch order with the real extension', () => {
    const plan = planZipNames(src(3), { mode: 'prefix', input: 'bookstore' }, 'webp');
    expect(plan.ok && [...plan.names.entries()]).toEqual([
      ['id0', 'bookstore-01.webp'], ['id1', 'bookstore-02.webp'], ['id2', 'bookstore-03.webp'],
    ]);
    expect(plan.ok && plan.archiveName).toBe('bookstore.zip');
    const png = planZipNames(src(1), { mode: 'prefix', input: '  My   Bookstore  ' }, 'png');
    expect(png.ok && png.archiveName).toBe('My-Bookstore.zip');
    expect(png.ok && [...png.names.values()]).toEqual(['My-Bookstore-01.png']);
  });
  it('numbers only the entries it is given, so filtered files leave no gaps', () => {
    const kept = src(5).filter((_, i) => i !== 1 && i !== 3);
    const plan = planZipNames(kept, { mode: 'prefix', input: 'b' }, 'png');
    expect(plan.ok && [...plan.names.entries()]).toEqual([['id0', 'b-01.png'], ['id2', 'b-02.png'], ['id4', 'b-03.png']]);
  });
  it('widens numbers past 99', () => {
    expect(sequenceNumber(7, 9)).toBe('07');
    expect(sequenceNumber(7, 120)).toBe('007');
    const plan = planZipNames(src(100), { mode: 'prefix', input: 'x' }, 'jpg');
    expect(plan.ok && [...plan.names.values()].at(-1)).toBe('x-100.jpg');
    expect(plan.ok && [...plan.names.values()][0]).toBe('x-001.jpg');
  });
  it('returns the validation error instead of names', () => {
    expect(planZipNames(src(2), { mode: 'prefix', input: 'a/b' }, 'webp').ok).toBe(false);
    expect(planZipNames(src(2), { mode: 'prefix', input: '' }, 'webp').ok).toBe(false);
  });
  it('rejects an unexpected extension', () => {
    expect(planZipNames(src(1), { mode: 'prefix', input: 'ok' }, 'web/p').ok).toBe(false);
  });
  it('an empty batch is fine', () => {
    const plan = planZipNames([], { mode: 'prefix', input: 'ok' }, 'webp');
    expect(plan.ok && plan.names.size).toBe(0);
  });
});

describe('assertPlainEntryNames', () => {
  it('accepts plain filenames', () => {
    expect(() => assertPlainEntryNames(['bookstore-01.webp', 'cart_original_750x1624.jpg', 'é-東京.webp'])).not.toThrow();
  });
  it('rejects paths, separators, drive prefixes, control characters and dot names', () => {
    for (const bad of ['a/b.png', '../x.png', '/abs.png', 'a\\b.png', 'C:x.png', 'nul\u0000.png', 'cr\r.png', 'del\u007f.png', '', '.', '..', ' lead.png', 'trail.png ']) {
      expect(() => assertPlainEntryNames([bad]), JSON.stringify(bad)).toThrow(ZipEntryNameError);
    }
  });
  it('rejects names that collide when case is ignored', () => {
    expect(() => assertPlainEntryNames(['Book-01.png', 'book-01.PNG'])).toThrow(/both be called/);
  });
  it('createZip refuses to write an unsafe archive', () => {
    expect(() => createZip([{ name: '../evil.png', data: new Uint8Array(1) }])).toThrow(ZipEntryNameError);
    expect(() => createZip([
      { name: 'a.png', data: new Uint8Array(1) },
      { name: 'A.png', data: new Uint8Array(1) },
    ])).toThrow(ZipEntryNameError);
  });
});
