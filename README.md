# Frame Prep

A browser tool for preparing portfolio case-study images. Drop in Figma screenshots, crop each one around the design decision you want to show, check it in a phone-width and a desktop-width case-study page, then export lightweight WebP files one at a time or as a ZIP.

## Run it

Needs Node 20+.

```bash
npm install
npm run dev        # http://localhost:5199
npm run build      # static build in dist/ (any static host or `npm run preview`)
```

## Workflow

1. **Add.** Drop PNG, JPG or WebP files anywhere in the window, or use **+ Add** / **Choose files**. Each file shows a thumbnail and its original dimensions. A bad file (wrong type, corrupt, empty, or over ~80 MP) is marked with its own error and doesn't affect the others.
2. **Crop.** Pick an aspect ratio: Original, 16:9, 4:3, 1:1 or 9:16. The canvas shows the **whole image**. Areas that will be cut are dimmed, and the crop boundary is drawn in orange. To adjust the crop:
   - Drag to move it.
   - Scroll to zoom.
   - Use the Zoom, Horizontal and Vertical sliders.
   - Use the keyboard: focus the canvas, then use the arrow keys (add Shift for bigger steps), `+`/`-` to zoom, and `0` to reset position and zoom.
   - Click **Reset crop** to go back to Original at full size.

   Each image keeps its own crop when you switch between images.
3. **Preview.** **Phone preview** shows a 390 px viewport. **Desktop preview** shows a 1440 px viewport. Both use the same crop as the editor. Once the encoded WebP is ready, the preview shows *that exact file*, so what you see is what you download.
   - **Image display width** sets how wide the image appears in the page. Defaults are 350 px (phone) and 1,200 px (desktop), up to the column width. You can show a 350 px phone screenshot inside a desktop case study, centred in the column. Each preview remembers its own width for the session.
   - The display width is **preview-only**. It never changes the crop, the WebP dimensions or the ZIP contents. The e2e test checks this by comparing hashes of the downloaded file and ZIP before and after changing it.
   - A plain-language note compares the export with the display width, for example "375 px image shown at 350 px. Sharp at 1×, below 2×." When the display width exceeds the export width, it says "This image will look soft at this size."
4. **Export.** Set the max width (never upscales) and quality. The panel shows the real encoded dimensions, file size and filename before you download. **Download WebP** saves the selected image. **Download all as ZIP** saves the whole batch.
   - Filenames follow the pattern `name_aspect_WxH.webp`, for example `checkout_16x9_1600x900.webp`.
   - If two files would get the same name, the later one gets `-2`, `-3` and so on, in batch order.
   - **Encoder.** Frame Prep uses the browser's own WebP encoder when it really produces WebP (Chrome, Edge, Firefox). Safari's canvas can't make WebP: asked for one, it quietly returns PNG. When that happens Frame Prep loads a bundled copy of libwebp (WebAssembly, via `@jsquash/webp`) and encodes the same cropped pixels at the same size and quality. The export panel says which encoder made the current file. If neither works, export is blocked with an error. A PNG is never saved under a `.webp` name.

## What stays local

Everything. Images are decoded, cropped, encoded and zipped inside the browser tab using Canvas.

- There is no backend, no account, no analytics and no AI. Images are never sent anywhere.
- The only extra request is in browsers without WebP encoding (Safari): the page fetches its bundled encoder (`assets/webp_enc*.wasm`, ~280–350 KB) from the same place it was served from. No CDN is used. Other browsers never download it.
- Your original files are only ever **read**. The browser gives the page no way to write to them.
- Closing the tab discards everything. Nothing is saved between sessions.

## Tests

```bash
npm test                      # unit: crop geometry, naming/collisions, ZIP writer
npm run samples               # generate test images into samples/ (Node; JPG/WebP need Python + Pillow)
npx playwright test           # builds for production, serves it with vite preview on :5299, then runs end-to-end
                              # tests in installed Google Chrome, desktop 1440×900 + phone 390×844
npm run verify:exports        # independent check of the downloaded files with Pillow
BOOKSTORE_IMAGE=/path/to/image.png npx playwright test display-width   # run the display-width check on a real image
```

The sample images use a labelled 100 px grid (cells A1, B1…), coloured corners numbered 1 to 4 (top-left, top-right, bottom-right, bottom-left), a centre crosshair, and a unique background colour per cell. That makes any crop identifiable by eye or by pixel comparison. The two `screen.png` duplicates use different colour schemes, so the checks can tell which one each export came from.

The full add → crop → preview → export flow runs twice per viewport. The first run uses Chrome's own encoder. The second makes Chrome's canvas behave like Safari's (WebP requests return PNG), which forces the bundled encoder. Two more tests cover a browser that claims WebP support but returns PNG, and the bundled encoder failing to load (error, nothing saved).

`verify_exports.py` checks every downloaded file:
- The bytes carry a real RIFF/WEBP signature.
- Pillow decodes the file as WebP.
- Dimensions and byte size equal what the UI showed.
- Nothing is upscaled.
- Pixels match the source cropped at the UI's rect, and clearly differ from a rect shifted by about 4%.
- Alpha survives in the transparent sample.
- Duplicates map to the correct source.
- ZIP entry names are unique and the ZIP's CRCs are valid.
- The browser-encoder and bundled-encoder runs have the same filenames, crops and dimensions, with near-identical pixels.

## Known limits

- **Two WebP encoders.** The browser's encoder and the bundled one are both libwebp, but different builds. Files from Safari can therefore differ by a few percent in byte size, with near-identical pixels (mean difference under 1 level in testing). The bundled encoder is slower, especially on phones, and it loads once per session. If it fails to load (for example offline before it was cached), reload the page to retry. The fallback was exercised in Chrome and verified with real downloads in Mac Safari. The hosted preview was also tested on an iPhone in Safari.
- **Very large images.** Decoding is capped at about 80 MP. Mobile browsers have lower canvas memory limits, so very tall full-page Figma exports may fail to encode on phones. The failure shows as a per-image error.
- **Rounding.** Crops are snapped to whole source pixels, so some ratios are off by under 1 px. For example, 9:16 of a 1000 px-tall image is 563 × 1000, not 562.5.
- **Colour.** Canvas works in sRGB. Wide-gamut (Display P3) PNGs from Figma may shift slightly. Partly transparent pixels go through premultiplied alpha, so their colour may change by a few levels.
- **Metadata.** No metadata (EXIF, ICC profile) is carried into the export.
- **ZIP compression.** Files in the ZIP are stored uncompressed, because WebP is already compressed.
- **Settings scope.** Export settings (max width, quality) apply to the whole batch. Crops are per image.
- **No persistence.** A reload empties the batch and resets preview display widths.
- **No pinch-to-zoom.** On touch devices, use the zoom slider.
