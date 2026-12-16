import { describe, expect, it } from 'vitest';
import { crc32, createZip, zipByteLength } from './zip';

describe('zip', () => {
  it('crc32 matches known value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('produces a well-formed archive', async () => {
    const blob = createZip([
      { name: 'a.txt', data: new TextEncoder().encode('hello') },
      { name: 'b.txt', data: new Uint8Array([1, 2, 3]) },
    ]);
    const buf = new Uint8Array(await blob.arrayBuffer());
    const dv = new DataView(buf.buffer);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    const eocd = buf.length - 22;
    expect(dv.getUint32(eocd, true)).toBe(0x06054b50);
    expect(dv.getUint16(eocd + 10, true)).toBe(2);
  });
});

it('archive byte length includes both UTF-8 filenames and ZIP headers', () => {
  const entries = [
    { name: 'portrait.jpg', data: Uint8Array.of(1, 2, 3) },
    { name: 'é-東京.webp', data: Uint8Array.of(4, 5) },
  ];
  expect(zipByteLength(entries.map(({ name, data }) => ({ name, bytes: data.length }))))
    .toBe(createZip(entries).size);
});
