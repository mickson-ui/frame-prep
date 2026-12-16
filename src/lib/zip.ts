// Minimal ZIP writer (STORE, no compression). WebP is already compressed, so
// deflating again would cost time for ~0% gain. No dependencies.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(d: Date) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const LOCAL_HEADER_BYTES = 30;
const CENTRAL_HEADER_BYTES = 46;
const END_BYTES = 22;
const UTF8 = new TextEncoder();

/** Exact archive size for the STORE writer below, including both UTF-8 filenames. */
export function zipByteLength(entries: readonly { name: string; bytes: number }[]): number {
  return entries.reduce(
    (size, entry) => size + entry.bytes + LOCAL_HEADER_BYTES + CENTRAL_HEADER_BYTES + 2 * UTF8.encode(entry.name).length,
    END_BYTES,
  );
}

export class ZipEntryNameError extends Error {}

/** C0 and C1 control characters, including DEL. */
const isControl = (ch: string) => {
  const cp = ch.codePointAt(0)!;
  return cp < 0x20 || (cp >= 0x7f && cp <= 0x9f);
};

/**
 * Every archive entry must be a plain filename: no folders, separators, drive
 * prefixes, control characters or dot-only names, and no two names that differ
 * only by letter case (they would overwrite each other when unzipped on macOS
 * or Windows). Throws instead of renaming, so what was previewed is what ships.
 */
export function assertPlainEntryNames(names: readonly string[]): void {
  const seen = new Set<string>();
  for (const name of names) {
    if (!name || name.trim() !== name || /^\.+$/.test(name)) {
      throw new ZipEntryNameError(`“${name}” isn’t a usable filename.`);
    }
    if ([...name].some((ch) => isControl(ch) || ch === '/' || ch === '\\' || ch === ':')) {
      const shown = [...name].map((ch) => (isControl(ch) ? '?' : ch)).join('');
      throw new ZipEntryNameError(`“${shown}” contains a path, drive or control character.`);
    }
    const key = name.normalize('NFC').toLowerCase();
    if (seen.has(key)) throw new ZipEntryNameError(`Two files would both be called “${name}” in the ZIP.`);
    seen.add(key);
  }
}

export function createZip(entries: ZipEntry[], now = new Date()): Blob {
  assertPlainEntryNames(entries.map((e) => e.name));
  const { time, date } = dosDateTime(now);
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const e of entries) {
    const name = UTF8.encode(e.name);
    const crc = crc32(e.data);
    const size = e.data.length;

    const local = new DataView(new ArrayBuffer(LOCAL_HEADER_BYTES));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); // STORE
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(local.buffer as ArrayBuffer, name as Uint8Array<ArrayBuffer>, e.data as Uint8Array<ArrayBuffer>);

    const cd = new DataView(new ArrayBuffer(46 + name.length));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, size, true);
    cd.setUint32(24, size, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    new Uint8Array(cd.buffer).set(name, CENTRAL_HEADER_BYTES);
    central.push(new Uint8Array(cd.buffer));

    offset += LOCAL_HEADER_BYTES + name.length + size;
  }

  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(END_BYTES));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);

  return new Blob([...parts, ...(central as Uint8Array<ArrayBuffer>[]), end.buffer as ArrayBuffer], {
    type: 'application/zip',
  });
}
