# Frame Prep — security and privacy

Invariants grounded in this repository. Do not add credentials, tokens, secrets, or customer images to the repo, issues, PRs, fixtures, or docs.

## Zero network uploads

Image decode, crop, encode, and ZIP creation run in the browser tab. `src/` contains no `fetch`, `XMLHttpRequest`, `sendBeacon`, or WebSocket upload of user files. The only dynamic import of app code is the same-origin WebP fallback (`src/lib/render.ts` → `src/lib/webpWasm.ts` → `@jsquash/webp`). Vite serves that `.wasm` next to the app; `vite.config.ts` excludes `@jsquash/webp` from dependency pre-bundling so the wasm URL stays valid.

User-visible copy states the same rule: top bar `Local only · nothing is uploaded` (`src/App.tsx`); export panel `Files are never uploaded or changed` (`src/components/ExportPanel.tsx`); `index.html` description `No image uploads.`

Original `File` objects are read, never rewritten (`src/lib/load.ts`). Exports are new blobs downloaded with object URLs (`src/lib/render.ts` `downloadBlob`).

## HTTP security-header baseline

This repository currently has **no** `vercel.json` and no other checked-in header config. Production is the static Vite build on Vercel (`README.md`, homepage `https://frame-prep.vercel.app/`).

Any future header file must be its own config PR (not bundled into a docs-only change) and must meet this baseline on HTML responses:

| Header | Required value |
| --- | --- |
| `Content-Security-Policy` | Strict policy that includes `frame-ancestors 'none'`. Allow only what the static app needs (same-origin scripts, styles, images, wasm, and `blob:` / `data:` URLs used for local preview and download). |
| `Strict-Transport-Security` | Long-lived HTTPS enforcement (Vercel already sends HSTS on the current production host). |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | A strict policy such as `strict-origin-when-cross-origin` or tighter |
| `Permissions-Policy` | Disable unused powerful features (camera, microphone, geolocation, payment, and similar) |

Until that config exists, treat missing CSP / `nosniff` / `Referrer-Policy` / `Permissions-Policy` as a known deployment gap, not as permission to weaken other invariants.

## ZIP path traversal and filename safety

`src/lib/zip.ts` `assertPlainEntryNames` requires every archive entry to be a plain filename:

- Rejects empty names, leading/trailing space, and dot-only names (`.`, `..`).
- Rejects `/`, `\`, `:`, and C0/C1 control characters (including DEL).
- Rejects two names that collide after NFC + lowercasing (macOS / Windows overwrite risk).
- Throws `ZipEntryNameError` instead of rewriting the name, so the preview matches the archive.

`createZip` calls `assertPlainEntryNames` before writing. Unit coverage is in `src/lib/zipNames.test.ts` (paths such as `../x.png`, separators, drive prefixes, control characters, case collisions).

`src/lib/zipNames.ts`:

- Prefix input is untrusted. After trim, only ASCII letters, digits, spaces, hyphens, and underscores are allowed, max 60 characters (`PREFIX_MAX_LENGTH`). Other characters are rejected, never silently stripped.
- Runs of spaces become one hyphen.
- Windows device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`) are rejected.
- Prefix mode writes `{prefix}-{nn}.{ext}` and `{prefix}.zip`. Extension must match `^[a-z0-9]+$`.

Single-download names go through `src/lib/names.ts` `slugify` (NFKD, strip marks, lowercase, non-alphanumerics to hyphens, max 60) and collision suffixes. ZIP “keep original names” uses those same export names.

The STORE writer uses 32-bit size and offset fields. It does not implement ZIP64. See [`VERIFY.md`](VERIFY.md) for the bound.

## Allowlisted `localStorage` settings

Key: `frame-prep.export-settings.v1` (`EXPORT_SETTINGS_KEY` in `src/lib/exportSettings.ts`).

`saveExportSettings` writes only `preset`, `format`, `maxWidth`, `quality`, and, when the preset is `custom`, `customSize`. The source comment is the allowlist: no names, images, crops, or enlargement approvals.

`loadExportSettings` accepts a saved object only when `preset` is a known id, `format` is allowed for that preset, `maxWidth` parses as an integer from 16 to 8000 (`MIN_EXPORT_WIDTH` / `MAX_EXPORT_WIDTH`), `quality` is a number from 0.3 to 1, and custom size passes `parseExactSize` (each side 16–8000, product ≤ 16,000,000). Malformed data, private mode, or blocked storage fall back to the default preset.

ZIP naming mode, prefix text, skip-larger, display widths, images, and crops are session-only (`src/App.tsx`). `e2e/settings.spec.ts` checks that reload restores export settings and clears the batch.

## External links

The only external link in app UI is the maker credit in `src/App.tsx`:

```tsx
<a className="maker small" href="https://bymiksik.com" target="_blank" rel="noopener">by miksík</a>
```

Required rule for every `target="_blank"` link: `rel="noopener noreferrer"`. The current credit sets `rel="noopener"` and does not set `noreferrer`. Closing that gap is an app change and does not belong in a docs-only PR. New external links must use `rel="noopener noreferrer"`.

## Memory and lifecycle cleanup

Required cleanup:

- `ImageBitmap.close()` when a decoded bitmap is discarded (`src/lib/load.ts` closes on empty or oversized images; `src/App.tsx` `removeItem` closes `it.bitmap`).
- `URL.revokeObjectURL` for thumbnail URLs, encoded preview URLs, and download URLs (`src/App.tsx` `putEncoded` / `removeItem`; `src/lib/render.ts` `downloadBlob` revokes after 10 seconds).
- Canvas reset after encode: `canvas.width = canvas.height = 0` in the encode `finally` in `src/App.tsx`.

Known leak (do not ignore in later app PRs): `addFiles` in `src/App.tsx` starts `decodeFile` per item. If the item is removed while status is still `loading`, the success path still calls `URL.createObjectURL(it.file)` and the `setItems` map finds no matching id, so the new `ImageBitmap` is never closed and the object URL is never revoked. `removeItem` only closes a bitmap and revokes a URL that are already stored on the item. Details and the required regression: [`VERIFY.md`](VERIFY.md).

`src/lib/load.ts` currently rejects empty files (`file.size === 0`) and, **after** `createImageBitmap`, rejects images over `MAX_PIXELS` (80,000,000). There is no pre-decode byte-size cap. A huge compressed file can still enter decode. That gap is listed in [`VERIFY.md`](VERIFY.md).

## Zero secrets and PII

- No API keys, tokens, or env vars are required to run or build (`README.md`).
- `.gitignore` excludes `.env` and `.env.*`.
- Do not put real customer screenshots, names, emails, or GPS-bearing photos in fixtures. E2E samples are generated (`npm run samples`). The EXIF fixture is a synthetic rotated JPG used to prove metadata is stripped (`scripts/make-extra-samples.py`, `e2e/formats.spec.ts`, `e2e/release.spec.ts`).
- `localStorage` must not grow to hold filenames, image bytes, or crop geometry.
- PR descriptions and docs must not paste secrets or personal data.
