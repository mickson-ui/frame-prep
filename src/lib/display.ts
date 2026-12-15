// Preview-only display sizing. Nothing here touches the crop or the export.

export type PreviewMode = 'phone' | 'desktop';

export const PREVIEW_LAYOUTS = {
  phone: { label: 'Phone', viewport: 390, gutter: 20, defaultWidth: 350, presets: [200, 280, 350] },
  desktop: { label: 'Desktop', viewport: 1440, gutter: 120, defaultWidth: 1200, presets: [350, 600, 800, 1200] },
} as const;

export const MIN_DISPLAY_WIDTH = 80;

/** The widest an image can be shown: the page's content column. */
export function maxDisplayWidth(mode: PreviewMode): number {
  const L = PREVIEW_LAYOUTS[mode];
  return L.viewport - L.gutter * 2;
}

export function clampDisplayWidth(mode: PreviewMode, w: number): number {
  if (!Number.isFinite(w)) return PREVIEW_LAYOUTS[mode].defaultWidth;
  return Math.min(maxDisplayWidth(mode), Math.max(MIN_DISPLAY_WIDTH, Math.round(w)));
}

const px = (n: number) => `${n.toLocaleString('en-US')} px`;

/** Plain-language sharpness note, e.g. "375 px image shown at 350 px. Sharp at 1×, below 2×." */
export function sharpnessMessage(exportWidth: number, displayWidth: number): { text: string; soft: boolean } {
  const lead = `${px(exportWidth)} image shown at ${px(displayWidth)}.`;
  if (displayWidth > exportWidth) return { text: `${lead} This image will look soft at this size.`, soft: true };
  if (exportWidth >= displayWidth * 2) return { text: `${lead} Sharp at 1× and 2×.`, soft: false };
  return { text: `${lead} Sharp at 1×, below 2×.`, soft: false };
}
