export type ExportFormat = 'jpeg' | 'webp';

export const FORMATS: Record<ExportFormat, { label: string; ext: string; mime: string }> = {
  jpeg: { label: 'JPG', ext: 'jpg', mime: 'image/jpeg' },
  webp: { label: 'WebP', ext: 'webp', mime: 'image/webp' },
};

export type PresetId = 'whatsapp' | 'portfolio' | 'reel';

export interface Preset {
  id: PresetId;
  label: string;
  format: ExportFormat;
  maxWidth: number;
  quality: number;
  /** Short spec line shown on the preset button. */
  summary: string;
  /** Exact output size (Reel Cover). The crop is filled, never stretched; enlarging needs consent. */
  exact?: { w: number; h: number };
  /** Formats the user may toggle between (first is the default). */
  formats?: ExportFormat[];
}

export const DEFAULT_QUALITY = 0.82;

export const PRESETS: Preset[] = [
  { id: 'whatsapp', label: 'WhatsApp', format: 'jpeg', maxWidth: 1600, quality: DEFAULT_QUALITY, summary: 'JPG · max 1,600 px' },
  { id: 'portfolio', label: 'Portfolio', format: 'webp', maxWidth: 1920, quality: DEFAULT_QUALITY, summary: 'WebP · max 1,920 px' },
  {
    id: 'reel',
    label: 'Reel Cover',
    format: 'jpeg',
    maxWidth: 1080,
    quality: DEFAULT_QUALITY,
    summary: 'JPG · 1,080 × 1,920',
    exact: { w: 1080, h: 1920 },
    formats: ['jpeg', 'webp'],
  },
];

export const REEL = PRESETS.find((p) => p.id === 'reel')!;

export const DEFAULT_PRESET: PresetId = 'portfolio';

export function presetById(id: PresetId): Preset {
  return PRESETS.find((p) => p.id === id)!;
}

export interface ExportSettings {
  preset: PresetId;
  format: ExportFormat;
  maxWidth: number;
  quality: number;
}

/** One click: format, size and quality all come from the preset. Crops are not part of settings. */
export function applyPreset(id: PresetId): ExportSettings {
  const p = presetById(id);
  return { preset: p.id, format: p.format, maxWidth: p.maxWidth, quality: p.quality };
}

/** True when max width or quality were adjusted away from the preset's values. */
export function isEdited(s: ExportSettings): boolean {
  const p = presetById(s.preset);
  return (
    s.maxWidth !== p.maxWidth || s.format !== p.format || Math.round(s.quality * 100) !== Math.round(p.quality * 100)
  );
}
