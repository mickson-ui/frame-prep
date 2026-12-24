# Frame Prep — design

Brand and UI craft rules for the Frame Prep workspace. There is no `BRAND.md` in this repo; these rules are taken from the live UI, `src/styles.css`, `src/App.tsx`, `index.html`, and `e2e/brand.spec.ts`.

## Brand

- Product name: **Frame Prep**. Page title and Open Graph title in `index.html` use that name.
- Maker credit: **by miksík** — all lowercase, with the accented `í`. Do not write `Miksik`, `miksik`, `By Miksik`, or `by Miksík`.
- The credit is the top-bar link in `src/App.tsx`: visible text `by miksík`, `href="https://bymiksik.com"`, `target="_blank"`. `e2e/brand.spec.ts` asserts the accessible name `by miksík` and that the link opens without replacing the current batch.
- The top-bar heading is the mark alone: `public/frameprep-logo.svg`, `alt="Frame Prep"`, displayed at 28×28. The heading’s visible text is empty (`e2e/brand.spec.ts`). Favicon is `public/frameprep-32.png` at 32×32.
- Privacy line in the top bar: `Local only · nothing is uploaded`.
- Sharing image: `public/og-image.png` (1200×630), referenced from `index.html`.

## Utility workspace

The app is a full-viewport dark tool, not a marketing page (`src/styles.css`):

- Background `#151515`, panels `#1c1c1c` / `#232323`, stage `#262626`, text `#ececec`, muted `#a3a3a3`.
- Accent `#ff6a2b` for primary actions and `:focus-visible` outlines.
- Layout: 44 px top bar; left image strip (240 px); centre stage; right crop/export column (320 px). Narrow viewports stack this layout; `e2e/qa-layout.spec.ts` checks that the page does not scroll sideways and that controls stay on screen.
- System UI font at 13 px; monospace for sizes and filenames (`.mono`).
- Copy stays short and operational: drop, crop, preview, export. Status text uses real dimensions and byte sizes (`src/lib/render.ts` `formatBytes`, `sizeChange`).

Keep new UI inside this workspace. Prefer existing panels, segmented controls, and the export column over new chrome.

## Fast visual feedback

Batch work must show state immediately:

- New files appear in the strip as `loading`, then `ready` or `error` (`src/types.ts`, `src/components/ImageStrip.tsx`).
- The active file shows `Reading {name}…` while decoding (`src/App.tsx`).
- Encode results update dimensions, byte size, and “bigger / smaller” copy as soon as the blob is ready (`src/components/ExportPanel.tsx`, `aria-live="polite"` on the active result).
- Phone and desktop previews show the encoded file when it matches current settings; until then they draw the crop (`src/components/PreviewStage.tsx`).
- ZIP size, included count, skipped names, naming errors, and enlargement prompts update from the same batch summary the download uses (`src/App.tsx`).
- Failed encodes are listed by source name and left out of the ZIP. One failure does not block the rest of the batch.

Do not hide progress behind a single blocking spinner for the whole batch. Each item reports its own decode and encode state.

## Accessible controls

- Keyboard crop: focus the crop canvas (`role="application"`). Arrows move, Shift for larger steps, `+` / `-` zoom, `0` resets (`src/components/CropStage.tsx`).
- Visible focus: `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }` in `src/styles.css`. `e2e/qa-layout.spec.ts` checks a visible focus indicator on keyboard stops.
- Touch: on the stacked/narrow layout, buttons, chips, inputs, presets, segmented controls, range inputs, and strip remove targets are at least 44×44 px (`src/styles.css`). The maker link is also 44 px tall. `README.md` states this for phones and tablets.
- Enlargement prompt (`src/components/UpscaleDialog.tsx`, `e2e/dialog-focus.spec.ts`): opens with focus on **Cancel**, so Enter does not approve; Esc cancels; Tab stays inside; closing returns focus to the download button that opened it.
- Export and crop controls use labels, `aria-pressed`, `aria-invalid`, `aria-live`, and `role="alert"` where the current components already do (`src/components/CropControls.tsx`, `src/components/ExportPanel.tsx`).
- Colour is not the only status signal: errors use text, failed strip items, and named lists.

When changing UI, keep these behaviours. Layout checks belong in `e2e/qa-layout.spec.ts` and brand checks in `e2e/brand.spec.ts`.
