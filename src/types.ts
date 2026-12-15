import type { CropState } from './lib/crop';
import type { EncoderKind } from './lib/render';

export interface Item {
  id: string;
  file: File;
  name: string;
  bytes: number;
  /** Object URL of the untouched original, for the thumbnail. */
  url: string | null;
  status: 'loading' | 'ready' | 'error';
  error?: string;
  width: number;
  height: number;
  bitmap?: ImageBitmap;
  crop: CropState;
}

export interface ExportSettings {
  maxWidth: number;
  quality: number;
}

export type EncodeEntry =
  | { key: string; status: 'ok'; blob: Blob; url: string; encoder: EncoderKind }
  | { key: string; status: 'error'; message: string };

export type ViewMode = 'crop' | 'phone' | 'desktop';
