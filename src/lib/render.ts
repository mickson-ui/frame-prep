import type { ExportFormat } from './presets';
import type { Rect } from './crop';

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  // Explicit sRGB: wide-gamut sources are converted on draw, and both encoders see sRGB pixels.
  const ctx = c.getContext('2d', { colorSpace: 'srgb' });
  if (!ctx) throw new Error('Canvas 2D is not available in this browser.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/**
 * Draw `rect` of `src` into a new outW×outH canvas. Large reductions are done in
 * halving steps, which keeps UI text in screenshots crisper than a single
 * bilinear pass. Transparency is preserved (canvases start fully transparent)
 * unless `background` is given, in which case the result is flattened onto it
 * (JPG has no alpha channel; without this, transparent areas turn black).
 */
export function renderCrop(
  src: CanvasImageSource,
  rect: Rect,
  outW: number,
  outH: number,
  background?: string,
): HTMLCanvasElement {
  let cur: CanvasImageSource = src;
  let sx = rect.x;
  let sy = rect.y;
  let sw = rect.w;
  let sh = rect.h;
  while (sw > outW * 2 && sh > outH * 2) {
    const nw = Math.max(outW, Math.round(sw / 2));
    const nh = Math.max(outH, Math.round(sh / 2));
    const step = makeCanvas(nw, nh);
    ctx2d(step).drawImage(cur, sx, sy, sw, sh, 0, 0, nw, nh);
    cur = step;
    sx = 0;
    sy = 0;
    sw = nw;
    sh = nh;
  }
  const out = makeCanvas(outW, outH);
  const ctx = ctx2d(out);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, outW, outH);
  }
  ctx.drawImage(cur, sx, sy, sw, sh, 0, 0, outW, outH);
  return out;
}

export class WebPUnsupportedError extends Error {
  constructor(detail: string) {
    super(`WebP encoding isn't available in this browser (${detail}). Nothing was saved.`);
    this.name = 'WebPUnsupportedError';
  }
}

export type EncoderKind = 'native' | 'wasm';
export interface Encoded {
  blob: Blob;
  encoder: EncoderKind;
}

async function hasWebPSignature(blob: Blob): Promise<boolean> {
  if (blob.size < 12) return false;
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const tag = (o: number) => String.fromCharCode(head[o], head[o + 1], head[o + 2], head[o + 3]);
  return tag(0) === 'RIFF' && tag(8) === 'WEBP';
}

/** Whether the browser's own canvas encoder can produce WebP. Safari can't. */
export function supportsWebPEncoding(): boolean {
  try {
    const c = makeCanvas(1, 1);
    return c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
}

let nativeWebP: boolean | null = null;
let wasmModule: Promise<typeof import('./webpWasm')> | null = null;

/** Which encoder the next export will use (the answer can change from native to wasm, never back). */
export function preferredEncoder(): EncoderKind {
  if (nativeWebP === null) nativeWebP = supportsWebPEncoding();
  return nativeWebP ? 'native' : 'wasm';
}

/**
 * Encode the canvas as WebP. Uses the browser's encoder when it really returns
 * WebP; otherwise (Safari returns PNG) lazy-loads the bundled libwebp and
 * encodes the very same canvas pixels at the same size and quality.
 * Rejects instead of ever returning a non-WebP blob.
 */
export async function encodeWebP(canvas: HTMLCanvasElement, quality: number): Promise<Encoded> {
  if (preferredEncoder() === 'native') {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
    if (!blob) {
      throw new Error('The browser could not encode this image (it may exceed the canvas size limit).');
    }
    if (blob.type === 'image/webp' && (await hasWebPSignature(blob))) return { blob, encoder: 'native' };
    // The browser claimed WebP support but handed back something else: stop trusting it.
    nativeWebP = false;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available in this browser.');
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);

  let mod: typeof import('./webpWasm');
  try {
    wasmModule ??= import('./webpWasm');
    mod = await wasmModule;
  } catch (err) {
    wasmModule = null; // allow a retry later
    throw new WebPUnsupportedError(`the built-in encoder failed to load: ${err instanceof Error ? err.message : err}`);
  }
  let buf: ArrayBuffer;
  try {
    buf = await mod.encodeWithWasm(pixels, quality);
  } catch (err) {
    // Emscripten fetches the .wasm on first use, so a load failure can surface here too.
    wasmModule = null;
    throw new WebPUnsupportedError(`the built-in encoder failed: ${err instanceof Error ? err.message : err}`);
  }
  const blob = new Blob([buf], { type: 'image/webp' });
  if (!(await hasWebPSignature(blob))) throw new WebPUnsupportedError('the built-in encoder returned an invalid file');
  return { blob, encoder: 'wasm' };
}

export class EncodeFormatError extends Error {
  constructor(format: string, got: string) {
    super(`The browser's ${format} encoder returned ${got || 'an unknown format'}. Nothing was saved.`);
    this.name = 'EncodeFormatError';
  }
}

/**
 * Some canvas encoders (including Safari) generate an EXIF APP1 header even
 * with no source metadata. Remove it without touching colour profiles,
 * JPEG tables, or the compressed image data.
 */
export async function stripJpegExif(blob: Blob): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new EncodeFormatError('JPG', 'an invalid JPEG header');
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0];
  const parts: Blob[] = [];
  let keepFrom = 0;
  let offset = 2;

  while (offset < bytes.length) {
    const start = offset;
    if (bytes[offset++] !== 0xff) break;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9) {
      // Canvas encoder metadata is in the headers before the first scan.
      if (parts.length === 0) return blob;
      parts.push(blob.slice(keepFrom));
      return new Blob(parts, { type: blob.type });
    }
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    const end = offset + length;
    if (length < 2 || end > bytes.length) break;
    if (marker === 0xe1 && length >= exif.length + 2 && exif.every((b, i) => bytes[offset + 2 + i] === b)) {
      parts.push(blob.slice(keepFrom, start));
      keepFrom = end;
    }
    offset = end;
  }
  throw new EncodeFormatError('JPG', 'an invalid JPEG header');
}

/**
 * Encode fresh canvas pixels as JPG, then remove any encoder-generated EXIF.
 * Rejects instead of ever returning a non-JPEG blob.
 */
export async function encodeJPEG(canvas: HTMLCanvasElement, quality: number): Promise<Encoded> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('The browser could not encode this image (it may exceed the canvas size limit).');
  const head = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (blob.type !== 'image/jpeg' || !isJpeg) throw new EncodeFormatError('JPG', isJpeg ? blob.type : 'a file without a JPEG signature');
  return { blob: await stripJpegExif(blob), encoder: 'native' };
}

export async function encodePNG(canvas: HTMLCanvasElement): Promise<Encoded> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The browser could not encode this image (it may exceed the canvas size limit).');
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  const head = new Uint8Array(await blob.slice(0, signature.length).arrayBuffer());
  if (blob.type !== 'image/png' || !signature.every((b, i) => head[i] === b)) {
    throw new EncodeFormatError('PNG', 'a file without a valid PNG type and signature');
  }
  return { blob, encoder: 'native' };
}

export type Format = ExportFormat;
export const JPEG_BACKGROUND = '#ffffff';

/** Render + encode through one path. JPG is flattened onto white; WebP keeps alpha. */
export function renderForFormat(src: CanvasImageSource, rect: Rect, outW: number, outH: number, format: Format) {
  return renderCrop(src, rect, outW, outH, format === 'jpeg' ? JPEG_BACKGROUND : undefined);
}

export function encodeImage(canvas: HTMLCanvasElement, format: Format, quality: number): Promise<Encoded> {
  if (format === 'png') return encodePNG(canvas);
  return format === 'jpeg' ? encodeJPEG(canvas, quality) : encodeWebP(canvas, quality);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/** Plain-language size change from real byte counts. */
export function sizeChange(before: number, after: number): { text: string; bigger: boolean } {
  if (before <= 0) return { text: '', bigger: false };
  const pct = ((after - before) / before) * 100;
  if (after > before) return { text: pct < 1 ? '<1% bigger' : `${Math.round(pct)}% bigger`, bigger: true };
  if (after === before) return { text: 'same size', bigger: false };
  return { text: -pct < 1 ? '<1% smaller' : `${Math.round(-pct)}% smaller`, bigger: false };
}
