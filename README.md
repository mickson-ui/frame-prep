# Frame Prep

**Crop a batch of screenshots, see how each will sit in a portfolio case study, then download the exact WebP you previewed.** Frame Prep runs in the browser. It never uploads your images or changes the originals.

## How to use it

1. **Add screenshots.** Drop in PNG, JPEG, or WebP files.
2. **Crop each image.** Keep the original ratio or choose 16:9, 4:3, 1:1, or 9:16. Drag to position, scroll to zoom, or use the sliders. Each image keeps its own crop while you work.
3. **Check the layout.** Switch between phone and desktop case-study previews. Set how wide the image should appear, including a narrow phone screenshot on a desktop page. Changing that width does not alter the exported file.
4. **Export.** Set a maximum width and quality, then download one WebP or the whole batch as a ZIP. Frame Prep never upscales and gives duplicate filenames distinct names.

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

Exports were verified in desktop Chrome and Mac Safari. The hosted preview was also tested on an iPhone in Safari. Reloading clears the batch. Very large images can exceed mobile canvas memory limits, and exports do not preserve EXIF or ICC profiles.

## Tests

```sh
npm test
npm run samples
npm run test:e2e
npm run verify:exports
```

The end-to-end checks need installed Google Chrome and generated fixtures. Fixture generation and export verification use Python 3 with Pillow. The tests exercise native and fallback encoding in Chrome; the export verifier checks the actual file format, dimensions, crop pixels, and ZIP contents.

## Contributing

Issues and pull requests are welcome. For an export bug, include the browser, source dimensions, crop ratio, and a non-sensitive sample if you can share one.

## License

[MIT](LICENSE). Third-party dependencies retain their own licenses.
