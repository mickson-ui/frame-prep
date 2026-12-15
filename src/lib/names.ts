import { ASPECTS, type Aspect } from './crop';

export function slugify(filename: string): string {
  const base = filename.replace(/\.[^./\\]+$/, '');
  const slug = base
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return slug || 'image';
}

export function aspectTag(aspect: Aspect): string {
  return ASPECTS.find((a) => a.id === aspect)?.tag ?? 'crop';
}

export interface NameInput {
  id: string;
  name: string;
  /** Aspect tag (16x9, original…) or 'reel'. */
  tag: string;
  w: number;
  h: number;
}

/**
 * Descriptive, collision-free names: `<name>_<aspect|reel>_<w>x<h>.<ext>`.
 * Clashes (e.g. two "Screen.png" files) get -2, -3… on the base name, in batch
 * order, so single downloads and ZIP entries always use the same name.
 */
export function buildExportNames(inputs: NameInput[], ext: string): Map<string, string> {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const it of inputs) {
    const base = slugify(it.name);
    const suffix = `_${it.tag}_${it.w}x${it.h}.${ext}`;
    let candidate = base + suffix;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base}-${n}${suffix}`;
    used.add(candidate.toLowerCase());
    out.set(it.id, candidate);
  }
  return out;
}

export function zipName(count: number, preset: string, date = new Date()): string {
  const d = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `frame-prep_${slugify(preset)}_${count}-image${count === 1 ? '' : 's'}_${d}.zip`;
}
