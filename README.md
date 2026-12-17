# Frame Prep

**Crop a batch of screenshots, see how each will sit in a portfolio case study, then download the exact JPG, WebP or PNG you previewed.** Frame Prep runs in the browser. It never uploads your images or changes the originals.

**[Open Frame Prep](https://frame-prep.vercel.app/)**

![Frame Prep demo: crop sample screenshots, switch between case-study previews, and export a batch](docs/demo.gif)

## Features

- Crop a batch with independent crops per image. Keep the original aspect ratio or choose 16:9, 4:3, 1:1, or 9:16.
- Preview exports in phone and desktop case-study layouts before downloading.
- Use WhatsApp, Portfolio, Reel Cover, or Custom size presets. Export JPG, WebP, or PNG, depending on the preset.
- Download one file or a batch ZIP, with optional prefix naming and a filter to skip exports that are larger than their originals.
- Process images locally in your browser without uploading them. Re-encoding strips source metadata such as EXIF and GPS.

## How to use it

1. **Add images.** Drop in screenshots, photos, or covers as PNG, JPEG, or WebP files.
2. **Crop each image.** Keep the original ratio or choose 16:9, 4:3, 1:1, or 9:16. Drag to position, scroll to zoom, or use the sliders. Each image keeps its own crop while you work.
3. **Check the layout.** Switch between phone and desktop case-study previews. Set how wide the image should appear, including a narrow phone screenshot on a desktop page. Changing that width does not alter the exported file.
4. **Export.** Pick a preset. One click sets format, size, and quality:
   - **WhatsApp:** JPG, max width 1,600 px.
   - **Portfolio:** WebP, max width 1,920 px.
   - **Reel Cover:** exactly 1,080 × 1,920 px. JPG by default, WebP optional.

   - **Custom size:** enter an exact width and height, then select **Apply size**. The crop fills the frame without stretching and is separate from your other crops. Each side can be 16 to 8,000 px, with a 16 million pixel total limit. Enlargement still needs your agreement.

   **PNG** preserves transparency and has no quality slider. It’s available in WhatsApp, Portfolio and Custom size as an optional format. Choose it for lossless screenshots, not necessarily smaller downloads. JPG and WebP start at quality 82. WhatsApp and Portfolio never upscale, and you can pick Small, Medium, Large, or Extra large below the presets, or enter a different size under **Custom width**. **Reset** returns to the preset's values. Switching presets never changes your crops.

   Reel Cover keeps its own 9:16 crop for each image, so your other crops stay as they are. The crop always fills the frame and is never stretched. Drag it or use the focal-point sliders to choose what stays in view. If a crop is smaller than 1,080 × 1,920, Frame Prep says how much it would be enlarged. It saves nothing until you agree: enlarge, choose another image, leave it out of the ZIP, or cancel. Changing that crop withdraws your agreement.

   For each image, the panel shows original and exported dimensions and real file sizes, and says when a file got bigger. Batch totals show the bytes saved or added. Images that fail to encode are listed by name and left out. Download one file or the whole batch as a ZIP. Frame Prep gives duplicate filenames distinct names, and file extensions always match the real format.

**ZIP size:** By default the ZIP includes every successful export. Turn on **Skip larger exports in ZIP** to leave out exports whose bytes exceed the original file. Frame Prep names each excluded file and updates the count and archive size. It never substitutes original files, and the single-image download still works even if its ZIP entry is excluded.

**ZIP filenames:** By default the ZIP uses the same names as single downloads (**Keep original names**). Choose **Use a prefix** and type, for example, `bookstore` to get `bookstore-01.webp`, `bookstore-02.webp` and so on, in the order shown in the image list, with the extension of the format you picked. The archive is named `bookstore.zip` too. A preview lists the ZIP name and its exact entry names before you download. Failed exports and files left out by **Skip larger exports in ZIP** are removed before numbering, so the numbers have no gaps. If you then leave images out at the enlargement prompt, the prompt names them and the remaining files keep the numbers from the preview. A prefix can use letters A–Z, numbers, spaces, hyphens and underscores, up to 60 characters. Runs of spaces become one hyphen. Invalid prefixes and names reserved by Windows pause the ZIP download until you fix them. Single downloads keep their usual names either way. Renaming never re-encodes: ZIP entries are byte-for-byte the files you'd get one at a time.

**Keyboard:** Focus the crop canvas. Use the arrow keys to move the crop, Shift for larger steps, `+` and `-` to zoom, or `0` to reset position and zoom. The enlargement prompt opens with focus on **Cancel**, so pressing Enter never approves it. Esc also cancels, Tab stays inside the prompt, and closing it returns focus to the download button you used.

**Touch:** On phones and tablets every control is at least 44 × 44 px.

## Run locally

Use Node.js 24 LTS.

```sh
npm ci
npm run dev
```

Open [localhost:5199](http://localhost:5199). To build for a static host:

```sh
npm run build
npm run preview
```

The deployable site is in `dist/`. No environment variables or backend are required.

## Privacy and browser support

Frame Prep uses React, TypeScript, Vite, and Canvas. Image decoding, cropping, encoding, and ZIP creation all happen in your tab. There are no accounts or analytics. If a browser cannot encode WebP natively, Frame Prep loads its bundled WebAssembly encoder from the same host and still processes pixels locally. It checks the output rather than saving a PNG with a WebP extension.

JPG exports respect the photo's EXIF orientation before cropping, render in sRGB, and flatten transparency onto white. Every export is re-encoded from pixels, so source metadata (EXIF, GPS, camera details, comments, colour profiles) never reaches the file. Frame Prep removes browser-generated EXIF from JPGs without re-encoding the pixels. Other output colour information may remain.

Your last export preset, format, width, and quality are remembered in this browser when local storage is available. Reloading clears all images and crops. A new max width applies when you press Enter or leave the field. Invalid widths leave the last applied width in use. Very large images can exceed mobile canvas memory limits.

### What has been tested

- **Chrome:** every feature in this README was tested in Google Chrome at three viewports: desktop (1,440 × 900), 1,180 × 820 landscape with touch, and phone (390 × 844, touch). The tests used the production build and inspected the downloaded files.
- **Safari before presets:** WebP export (including the bundled encoder) was checked in Mac Safari and on an iPhone before the presets were added.
- **ZIP filenames:** tested in Google Chrome at all three viewports and in Playwright's WebKit build at desktop and phone sizes. Playwright WebKit is close to Safari's engine but isn't Safari. ZIP naming hasn't been checked in real Mac or iPhone Safari yet.
- **Mac Safari with presets:** all three presets and single and ZIP downloads were checked with a local test fixture. The JPG fix was verified on an EXIF-rotated photo: upright pixels, no EXIF or GPS, and matching JPGs inside the ZIP. The local fixture loader bypassed the native file picker. A separate protected-preview check confirmed normal file selection and downloads in both Mac and iPhone Safari.

## Tests

```sh
npm test
npm run samples
npm run test:e2e
npm run verify:exports
python3 scripts/verify_zip_names.py
```

The end-to-end checks need installed Google Chrome and generated fixtures. Fixture generation and export verification use Python 3 with Pillow. `npm run test:e2e` builds the app for production and serves it on port 5299, then runs in Chrome at desktop, 1,180 px landscape, and phone sizes. The ZIP filename tests also run in Playwright's WebKit at desktop and phone sizes (`npx playwright install webkit` first).

The browser tests cover:
- All three presets.
- A release batch of 12 files. It includes an EXIF-rotated JPG with GPS data, a transparent PNG, duplicate names, a small source that needs enlarging for Reel Cover, a corrupt PNG, and a text file.
- The enlargement prompt, by mouse and keyboard.
- Layout: no sideways scrolling, no clipped or cut-off controls, visible focus on every keyboard stop, and touch-target size.
- Native and fallback WebP encoding.
- That originals are unchanged.
- ZIP filenames, as separate PNG and WebP runs: default names, duplicate source names, invalid prefixes, the larger-export filter on and off, every file excluded, and both enlargement choices. Each ZIP's size and entries must match what the page showed, and each entry must be byte-identical to that image's single download.

The export verifier reads the actual downloaded files and ZIPs. It checks:
- Format signature, dimensions, and byte size.
- That crop pixels match the chosen crop.
- Upright orientation and white flattening.
- That no EXIF, GPS, or comment data remains.
- Unique ZIP entries.
- That the batch totals shown equal the real byte sums.

`scripts/verify_zip_names.py` reopens the ZIPs from the filename tests with Python's `zipfile`. It checks each archive's size and entry names against what the page promised, plus CRCs, plain filenames, and real image bytes.

## Contributing

Issues and pull requests are welcome. For an export bug, include the browser, source dimensions, crop ratio, and a non-sensitive sample if you can share one.

## License

[MIT](LICENSE). Third-party dependencies retain their own licenses.
