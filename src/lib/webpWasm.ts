/**
 * Bundled libwebp encoder (via @jsquash/webp). This module is only ever loaded
 * with a dynamic import, so browsers with a working native WebP encoder never
 * download it. Vite bundles the .wasm next to the app; nothing comes from a CDN.
 */
import encode from '@jsquash/webp/encode';

/** `quality` is 0–1, the same value the native canvas encoder receives. */
export async function encodeWithWasm(pixels: ImageData, quality: number): Promise<ArrayBuffer> {
  return encode(pixels, { quality: quality * 100 });
}
