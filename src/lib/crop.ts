// Pure crop geometry. All rects are integer pixels in the ORIGINAL image's
// coordinate space. The same rect drives the editor overlay, the previews and
// the export, so framing cannot drift between them.

export type Aspect = 'original' | '16:9' | '4:3' | '1:1' | '9:16';

export const ASPECTS: { id: Aspect; label: string; tag: string }[] = [
  { id: 'original', label: 'Original', tag: 'original' },
  { id: '16:9', label: '16:9', tag: '16x9' },
  { id: '4:3', label: '4:3', tag: '4x3' },
  { id: '1:1', label: '1:1', tag: '1x1' },
  { id: '9:16', label: '9:16', tag: '9x16' },
];

export interface CropState {
  aspect: Aspect;
  /** Target ratio for a custom exact-size crop. */
  customRatio?: number;
  /** 1 = largest crop of this aspect that fits the image. */
  zoom: number;
  /** Desired crop centre, normalised 0..1 of image width/height. */
  cx: number;
  cy: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DEFAULT_CROP: CropState = { aspect: 'original', zoom: 1, cx: 0.5, cy: 0.5 };

/** The crop never gets smaller than this many source pixels on its short side. */
export const MIN_CROP_PX = 48;
export const MAX_ZOOM = 12;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function aspectRatio(aspect: Aspect, w: number, h: number): number {
  switch (aspect) {
    case 'original':
      return w / h;
    case '16:9':
      return 16 / 9;
    case '4:3':
      return 4 / 3;
    case '1:1':
      return 1;
    case '9:16':
      return 9 / 16;
  }
}

/** Largest w×h of ratio r that fits inside the image. */
function baseSize(r: number, w: number, h: number) {
  return w / h > r ? { w: h * r, h } : { w, h: w / r };
}

export function maxZoom(aspect: Aspect, w: number, h: number, customRatio?: number): number {
  const b = baseSize(customRatio ?? aspectRatio(aspect, w, h), w, h);
  return Math.max(1, Math.min(MAX_ZOOM, Math.min(b.w, b.h) / MIN_CROP_PX));
}

/** Integer crop size for a given aspect + zoom. */
export function cropSize(aspect: Aspect, zoom: number, w: number, h: number, customRatio?: number) {
  const r = customRatio ?? aspectRatio(aspect, w, h);
  const z = clamp(zoom, 1, maxZoom(aspect, w, h, customRatio));
  const b = baseSize(r, w, h);
  if (customRatio !== undefined) return { w: b.w / z, h: b.h / z, zoom: z };
  const cw = clamp(Math.round(b.w / z), 1, w);
  const ch = clamp(Math.round(cw / r), 1, h);
  return { w: cw, h: ch, zoom: z };
}

export function cropRect(crop: CropState, w: number, h: number): Rect {
  const s = cropSize(crop.aspect, crop.zoom, w, h, crop.customRatio);
  const x = clamp(crop.cx * w - s.w / 2, 0, w - s.w);
  const y = clamp(crop.cy * h - s.h / 2, 0, h - s.h);
  return { x: crop.customRatio ? x : Math.round(x), y: crop.customRatio ? y : Math.round(y), w: s.w, h: s.h };
}

/** Clamp zoom and centre so the stored state always describes the visible rect. */
export function normalizeCrop(crop: CropState, w: number, h: number): CropState {
  const s = cropSize(crop.aspect, crop.zoom, w, h, crop.customRatio);
  const hx = s.w / 2 / w;
  const hy = s.h / 2 / h;
  return {
    ...crop,
    zoom: s.zoom,
    cx: hx >= 0.5 ? 0.5 : clamp(crop.cx, hx, 1 - hx),
    cy: hy >= 0.5 ? 0.5 : clamp(crop.cy, hy, 1 - hy),
  };
}

/** Pan range of the centre on each axis (0 when the crop spans that axis). */
export function panRange(crop: CropState, w: number, h: number) {
  const s = cropSize(crop.aspect, crop.zoom, w, h, crop.customRatio);
  const hx = s.w / 2 / w;
  const hy = s.h / 2 / h;
  return { minX: hx, maxX: 1 - hx, minY: hy, maxY: 1 - hy, canX: w - s.w >= 1, canY: h - s.h >= 1 };
}

export interface OutputSize {
  w: number;
  h: number;
  /**
   * 'source': the crop is at or below max width, so it's exported 1:1 (never upscaled).
   * 'exact': a fixed output size (Reel Cover); see `upscale` for whether that enlarges.
   */
  limitedBy: 'max-width' | 'source' | 'exact';
  /** For exact sizes: how much the crop is enlarged (>1), or null if it is only reduced. */
  upscale?: number | null;
}

export function outputSize(rect: Rect, maxWidth: number): OutputSize {
  const mw = Math.max(1, Math.floor(maxWidth));
  if (rect.w <= mw) return { w: rect.w, h: rect.h, limitedBy: 'source' };
  return { w: mw, h: Math.max(1, Math.round((rect.h * mw) / rect.w)), limitedBy: 'max-width' };
}

/** Reel Cover's own crop: 9:16, filling the frame, centred. Kept separately from the image's regular crop. */
export const REEL_CROP: CropState = { aspect: '9:16', zoom: 1, cx: 0.5, cy: 0.5 };

/**
 * The exact source area for a fixed-size output: the integer crop rect trimmed
 * by under a pixel (fractional, centred) so its ratio is exactly outW:outH.
 * Scaling it to outW×outH therefore never stretches.
 */
export function exactSourceRect(rect: Rect, outW: number, outH: number): Rect {
  const r = outW / outH;
  const w = Math.min(rect.w, rect.h * r);
  const h = w / r;
  return { x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h };
}

/** Fixed output size (Reel Cover). Reports enlargement instead of silently doing it. */
export function exactOutput(rect: Rect, outW: number, outH: number): OutputSize {
  const src = exactSourceRect(rect, outW, outH);
  const factor = outW / src.w;
  return { w: outW, h: outH, limitedBy: 'exact', upscale: factor > 1 + 1e-9 ? factor : null };
}
