# Frame Prep

**Crop a batch of screenshots, see how each will sit in a portfolio case study, then download the exact JPG or WebP you previewed.** Frame Prep runs in the browser. It never uploads your images or changes the originals.

## How to use it

1. **Add images.** Drop in screenshots, photos, or covers as PNG, JPEG, or WebP files.
2. **Crop each image.** Keep the original ratio or choose 16:9, 4:3, 1:1, or 9:16. Drag to position, scroll to zoom, or use the sliders. Each image keeps its own crop while you work.
3. **Check the layout.** Switch between phone and desktop case-study previews. Set how wide the image should appear, including a narrow phone screenshot on a desktop page. Changing that width does not alter the exported file.
4. **Export.** Pick a preset. One click sets format, size, and quality:
   - **WhatsApp:** JPG, max width 1,600 px.
   - **Portfolio:** WebP, max width 1,920 px.
   - **Reel Cover:** exactly 1,080 × 1,920 px. JPG by default, WebP optional.

   All presets start at quality 82. WhatsApp and Portfolio never upscale, and you can adjust their max width below the presets. **Reset** returns to the preset's values. Switching presets never changes your crops.

   Reel Cover keeps its own 9:16 crop for each image, so your other crops stay as they are. The crop always fills the frame and is never stretched. Drag it or use the focal-point sliders to choose what stays in view. If a crop is smaller than 1,080 × 1,920, Frame Prep says how much it would be enlarged. It saves nothing until you agree: enlarge, choose another image, leave it out of the ZIP, or cancel. Changing that crop withdraws your agreement.

   For each image, the panel shows original and exported dimensions and real file sizes, and says when a file got bigger. Batch totals show the bytes saved or added. Images that fail to encode are listed by name and left out. Download one file or the whole batch as a ZIP. Frame Prep gives duplicate filenames distinct names, and file extensions always match the real format.

**Keyboard:** Focus the crop canvas. Use the arrow keys to move the crop, Shift for larger steps, `+` and `-` to zoom, or `0` to reset position and zoom.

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

JPG exports respect the photo's EXIF orientation before cropping, render in sRGB, and flatten transparency onto white. Every export is re-encoded from pixels, so source metadata (EXIF, GPS, camera details, comments, colour profiles) never reaches the file. Browsers may tag the output as sRGB.

WebP exports were verified in desktop Chrome and Mac Safari. The hosted preview was also tested on an iPhone in Safari. JPG export has so far been verified in Chrome only. Reloading clears the batch. Very large images can exceed mobile canvas memory limits.

## Tests

```sh
npm test
npm run samples
npm run test:e2e
npm run verify:exports
```

The end-to-end checks need installed Google Chrome and generated fixtures. Fixture generation and export verification use Python 3 with Pillow. The tests exercise all three presets, Reel Cover's enlargement prompt, and native and fallback WebP encoding in Chrome. The export verifier checks the actual downloaded files and ZIP contents: format signature, dimensions, byte size, crop pixels, upright orientation, white flattening, and absence of EXIF and GPS data.

## Contributing

Issues and pull requests are welcome. For an export bug, include the browser, source dimensions, crop ratio, and a non-sensitive sample if you can share one.

## License

[MIT](LICENSE). Third-party dependencies retain their own licenses.
