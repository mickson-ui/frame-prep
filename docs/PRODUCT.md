# Frame Prep — product

## What it is

Frame Prep is a browser tool by miksík for preparing a batch of screenshots for a portfolio case study. A person drops in PNG, JPEG, or WebP files, crops each image, checks phone and desktop layouts, and downloads the same JPG, WebP, or PNG they previewed — one file or a ZIP.

All decode, crop, encode, and ZIP work happens in the tab (`README.md`, `src/App.tsx`, `src/lib/load.ts`, `src/lib/render.ts`, `src/lib/zip.ts`). The app never uploads images and never writes back to the original files. Every export is re-encoded from pixels, so source EXIF, GPS, camera details, comments, and colour profiles do not travel with the download. JPG output also strips encoder-generated EXIF (`src/lib/render.ts`).

The public app is [https://frame-prep.vercel.app/](https://frame-prep.vercel.app/). The stack is React, TypeScript, Vite, and Canvas. There are no accounts and no analytics.

## Core user journeys

### 1. Batch load

1. Open the app. The empty stage says **Drop images here** and accepts several files at once (`src/App.tsx`).
2. Drop files on the window, or use **Choose files** / **+ Add**. The file input accepts `.png`, `.jpg`, `.jpeg`, `.webp` (`src/lib/load.ts` `ACCEPT_ATTR`).
3. Each file decodes on its own. A bad file shows an error on that item; the rest of the batch stays usable.
4. Ready items appear in the left **Images** strip with a thumbnail. Selecting an item opens it on the crop stage.

Accepted inputs are PNG, JPEG, and WebP. Empty files, undecodable files, images with no pixels, and images over about 80 megapixels are rejected after the decode attempt (`MAX_PIXELS` in `src/lib/load.ts`).

### 2. Crop, resize, and settings

1. Crop each image independently. Keep the original ratio, or choose 16:9, 4:3, 1:1, or 9:16 (`src/lib/crop.ts`, `src/components/CropControls.tsx`).
2. Drag to position, scroll to zoom, or use the sliders. With the crop canvas focused: arrow keys move, Shift for larger steps, `+` / `-` zoom, `0` resets (`src/components/CropStage.tsx`, `README.md`).
3. Switch **Crop**, **Phone preview**, and **Desktop preview**. Preview display width is layout-only; it does not change the exported file (`src/lib/display.ts`, `src/components/PreviewStage.tsx`).
4. Pick an export preset in `src/lib/presets.ts`:
   - **WhatsApp:** JPG, max width 1,600 px (PNG optional).
   - **Portfolio:** WebP, max width 1,920 px (PNG optional). Default preset.
   - **Reel Cover:** exactly 1,080 × 1,920 px. JPG by default, WebP optional. Uses a separate 9:16 crop per image.
   - **Custom size:** exact width and height, each side 16–8,000 px, at most 16 million pixels (`src/lib/exportSettings.ts`).
5. WhatsApp and Portfolio never upscale. Reel Cover and Custom size ask before enlarging (`src/components/UpscaleDialog.tsx`). Changing that crop withdraws the earlier agreement.
6. JPG and WebP start at quality 82. PNG has no quality slider and keeps transparency. JPG flattens transparency onto white.
7. Last preset, format, width, quality, and custom size are remembered in this browser when `localStorage` is available (`src/lib/exportSettings.ts`). Reload clears images and crops.

### 3. ZIP export

1. The export panel shows original vs exported dimensions and real byte sizes, including when a file grew.
2. Download the active image, or **Download ZIP** for the batch.
3. ZIP options (`src/components/ExportPanel.tsx`, `src/lib/zipNames.ts`, `src/lib/names.ts`):
   - **Keep original names** (default): same names as single downloads.
   - **Use a prefix:** `prefix-01.webp`, `prefix-02.webp`, … and `prefix.zip`. Allowed characters: A–Z, numbers, spaces, hyphens, underscores, up to 60 characters. Invalid prefixes and Windows reserved names pause the ZIP until fixed.
   - **Skip larger exports in ZIP:** leaves out exports whose bytes exceed the original file. Single-image download still works.
4. Failed encodes and skipped files are removed before prefix numbering, so numbers have no gaps. Renaming never re-encodes; ZIP entries are the same bytes as the single downloads (`src/App.tsx` `buildZip`).
5. Default archive name when keeping original names: `frame-prep_<preset>_<n>-image(s)_<date>.zip` (`zipName` in `src/lib/names.ts`).

## Non-goals and $0-tier boundary

Frame Prep stays a local, static, $0-tier utility:

- No image upload, cloud library, user accounts, or server-side processing.
- No analytics, tracking pixels, or third-party CDNs for the encoder. The WebP fallback is bundled (`src/lib/webpWasm.ts`).
- No environment variables and no backend (`README.md`).
- No editing of the original files on disk.
- No promise that every browser/device can process very large images; mobile canvas memory limits still apply (`README.md`).
- No ZIP64. The writer in `src/lib/zip.ts` uses 32-bit ZIP fields.

Out of scope for product work unless a later approved PR says otherwise: paid APIs, new hosted services, new runtime dependencies, and config/header changes. Docs-only operating-system PRs must not change app behaviour.
