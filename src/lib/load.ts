const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const ACCEPTED_EXT = /\.(png|jpe?g|webp)$/i;
/** ~80 MP. Above this, decoding + canvas work tends to crash mobile tabs. */
export const MAX_PIXELS = 80_000_000;

export const ACCEPT_ATTR = '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';

export function isAcceptedFile(file: File): boolean {
  if (file.type) return ACCEPTED_TYPES.includes(file.type);
  return ACCEPTED_EXT.test(file.name);
}

export interface Decoded {
  bitmap: ImageBitmap;
  width: number;
  height: number;
}

/** Decode a file for display/export. The File itself is only ever read. */
export async function decodeFile(file: File): Promise<Decoded> {
  if (!isAcceptedFile(file)) {
    const ext = file.name.includes('.') ? file.name.split('.').pop() : file.type || 'unknown';
    throw new Error(`Not a PNG, JPG or WebP (.${ext}).`);
  }
  if (file.size === 0) throw new Error('File is empty.');
  let bitmap: ImageBitmap;
  try {
    // Apply EXIF orientation before anything else, so crop, preview and export
    // all work on the upright image; convert colours to sRGB on decode.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image', colorSpaceConversion: 'default' });
  } catch {
    throw new Error("Couldn't decode this image. It may be damaged or not really a PNG/JPG/WebP.");
  }
  const { width, height } = bitmap;
  if (!width || !height) {
    bitmap.close();
    throw new Error('Image has no pixels.');
  }
  if (width * height > MAX_PIXELS) {
    bitmap.close();
    throw new Error(`Too large to process safely (${width} × ${height}). Limit is about 80 megapixels.`);
  }
  return { bitmap, width, height };
}
