import { DEFAULT_PRESET, PRESETS, applyPreset, type ExportSettings } from './presets';

export const EXPORT_SETTINGS_KEY = 'frame-prep.export-settings.v1';
export const MIN_EXPORT_WIDTH = 16;
export const MAX_EXPORT_WIDTH = 8000;

export function parseExportWidth(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= MIN_EXPORT_WIDTH && n <= MAX_EXPORT_WIDTH ? n : null;
}

export const MAX_EXACT_PIXELS = 16_000_000;

export function parseExactSize(width: string, height: string): { w: number; h: number } | null {
  const w = parseExportWidth(width);
  const h = parseExportWidth(height);
  return w && h && w * h <= MAX_EXACT_PIXELS ? { w, h } : null;
}

export function loadExportSettings(): ExportSettings {
  const fallback = applyPreset(DEFAULT_PRESET);
  try {
    const raw = window.localStorage.getItem(EXPORT_SETTINGS_KEY);
    if (!raw) return fallback;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback;
    const saved = value as Record<string, unknown>;
    const preset = PRESETS.find((p) => p.id === saved.preset);
    if (!preset) return fallback;
    const defaults = applyPreset(preset.id);
    const format = (preset.formats ?? [preset.format]).find((f) => f === saved.format) ?? defaults.format;
    const maxWidth = preset.exact || typeof saved.maxWidth !== 'number'
      ? defaults.maxWidth
      : parseExportWidth(String(saved.maxWidth)) ?? defaults.maxWidth;
    const quality = typeof saved.quality === 'number' && saved.quality >= 0.3 && saved.quality <= 1
      ? Math.round(saved.quality * 100) / 100
      : defaults.quality;
    const size = saved.customSize as { w?: unknown; h?: unknown } | null | undefined;
    const customSize = preset.id === 'custom' && typeof size?.w === 'number' && typeof size?.h === 'number'
      ? parseExactSize(String(size.w), String(size.h))
      : null;
    return { preset: preset.id, format, maxWidth, quality, ...(customSize ? { customSize } : {}) };
  } catch {
    // Private mode, blocked storage, or malformed data must not prevent use.
    return fallback;
  }
}

export function saveExportSettings({ preset, format, maxWidth, quality, customSize }: ExportSettings): void {
  try {
    // Deliberate allowlist: no names, images, crops, or enlargement approvals.
    window.localStorage.setItem(EXPORT_SETTINGS_KEY, JSON.stringify({ preset, format, maxWidth, quality, ...(preset === 'custom' && customSize ? { customSize } : {}) }));
  } catch {
    // Exporting still works with in-memory settings if storage is unavailable.
  }
}
