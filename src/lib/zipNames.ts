// ZIP entry naming. Pure functions, no UI, so the rules can be unit tested.
// Names are worked out from files that are already encoded; nothing here re-encodes.

export const PREFIX_MAX_LENGTH = 60;

export type ZipNaming = { mode: 'original' } | { mode: 'prefix'; input: string };

export type PrefixResult = { ok: true; prefix: string } | { ok: false; error: string };

const ALLOWED = /^[A-Za-z0-9 _-]+$/;
const WINDOWS_DEVICE_NAME = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

const show = (ch: string) => {
  const cp = ch.codePointAt(0)!;
  // Spell out invisible or control characters rather than echoing them.
  return cp < 0x21 || (cp >= 0x7f && cp <= 0xa0) || /\p{Z}|\p{C}/u.test(ch)
    ? `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
    : `“${ch}”`;
};

/**
 * The prefix is untrusted text. Trim it, then accept only ASCII letters,
 * digits, spaces, hyphens and underscores, at most 60 characters. Runs of
 * spaces become one hyphen. Anything else is rejected, never silently removed.
 */
export function validatePrefix(raw: string): PrefixResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'Enter a prefix, or choose “Keep original names”.' };
  const length = [...trimmed].length;
  if (length > PREFIX_MAX_LENGTH) {
    return { ok: false, error: `Use ${PREFIX_MAX_LENGTH} characters or fewer. This prefix has ${length}.` };
  }
  if (!ALLOWED.test(trimmed)) {
    const bad = [...new Set([...trimmed].filter((ch) => !ALLOWED.test(ch)))];
    const listed = bad.slice(0, 3).map(show).join(', ') + (bad.length > 3 ? ` and ${bad.length - 3} more` : '');
    return { ok: false, error: `Remove ${listed}. Use only letters A–Z, numbers, spaces, hyphens and underscores.` };
  }
  const prefix = trimmed.replace(/ +/g, '-');
  if (WINDOWS_DEVICE_NAME.test(prefix)) {
    return { ok: false, error: 'Choose a different prefix. This name is reserved by Windows.' };
  }
  return { ok: true, prefix };
}

/** Sequence numbers are at least two digits, and as wide as the largest number. */
export function sequenceNumber(n: number, count: number): string {
  return String(n).padStart(Math.max(2, String(count).length), '0');
}

export interface ZipNameSource {
  id: string;
  /** The file's single-download name, used as-is in "Keep original names" mode. */
  defaultName: string;
}

export type ZipNamePlan = { ok: true; names: Map<string, string>; archiveName: string | null } | { ok: false; error: string };

/**
 * Names for the files that will actually go in the ZIP, in batch order.
 * `entries` must already exclude failed exports and skipped larger files, so
 * numbering has no gaps. `ext` is the real export extension.
 */
export function planZipNames(entries: readonly ZipNameSource[], naming: ZipNaming, ext: string): ZipNamePlan {
  if (naming.mode === 'original') return { ok: true, names: new Map(entries.map((e) => [e.id, e.defaultName])), archiveName: null };
  if (!/^[a-z0-9]+$/.test(ext)) return { ok: false, error: 'Unknown export format.' };
  const checked = validatePrefix(naming.input);
  if (!checked.ok) return checked;
  return {
    ok: true,
    archiveName: `${checked.prefix}.zip`,
    names: new Map(entries.map((e, i) => [e.id, `${checked.prefix}-${sequenceNumber(i + 1, entries.length)}.${ext}`])),
  };
}
