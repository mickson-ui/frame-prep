# Frame Prep — verification

Exact commands from this repository, known failure modes, and the evidence a pull request must carry. Do not invent scripts. `package.json` defines the npm scripts below.

Use Node.js 24 LTS (`README.md`). End-to-end checks need installed Google Chrome. Sample generation and export verification need Python 3 with Pillow. ZIP filename WebKit projects need Playwright’s WebKit build.

## Commands

Install:

```sh
npm ci
```

Unit tests (Vitest; `vite.config.ts` includes `src/**/*.test.ts`):

```sh
npm test
```

That runs `vitest run`. Current unit files:

- `src/lib/crop.test.ts`
- `src/lib/names.test.ts`
- `src/lib/render.test.ts`
- `src/lib/zip.test.ts`
- `src/lib/zipNames.test.ts`

TypeScript + Vite production build (`tsc -b && vite build`):

```sh
npm run build
```

Dependency audit (not an npm script; run from the repo root):

```sh
npm audit
```

Generate E2E fixtures:

```sh
npm run samples
```

That runs `node scripts/make-samples.mjs samples && python3 scripts/make-extra-samples.py samples`.

Playwright E2E (`playwright test`). Config builds with `npm run build` and serves `vite preview` on port 5299:

```sh
npx playwright install webkit
npm run test:e2e
```

All 14 specs in `e2e/`:

1. `e2e/brand.spec.ts`
2. `e2e/custom-size.spec.ts`
3. `e2e/dialog-focus.spec.ts`
4. `e2e/display-width.spec.ts`
5. `e2e/flow.spec.ts`
6. `e2e/formats.spec.ts`
7. `e2e/qa-layout.spec.ts`
8. `e2e/reel-encode-race.spec.ts`
9. `e2e/reel-label.spec.ts`
10. `e2e/reel.spec.ts`
11. `e2e/release.spec.ts`
12. `e2e/settings.spec.ts`
13. `e2e/zip-filter.spec.ts`
14. `e2e/zip-names.spec.ts`

Chrome projects: `desktop-chrome` (1440×900), `tablet-landscape-chrome` (1180×820, touch), `phone-chrome` (390×844, touch). WebKit projects `desktop-webkit` and `phone-webkit` run only `zip-names`, `brand`, `reel-label`, and `reel-encode-race` (`playwright.config.ts`).

Independent download checks after E2E:

```sh
npm run verify:exports
python3 scripts/verify_zip_names.py
```

`npm run verify:exports` runs `python3 scripts/verify_exports.py test-output`.

Local app (dev server port 5199):

```sh
npm run dev
```

Preview of `dist/`:

```sh
npm run preview
```

Docs-only PRs still run `npm test`, `npm run build`, and `npm audit` to show the tree is unchanged in behaviour. They do not need a full E2E pass unless the docs claim a product behaviour change.

## Known failure modes

These are present in current `main` source. A P1 fix for any of them must follow the evidence rules in the next section.

### Mid-decode item removal leaks `ImageBitmap` / object URL (`src/App.tsx`)

`addFiles` inserts items with `status: 'loading'`, then calls `decodeFile`. On success it always runs `URL.createObjectURL(it.file)` and `setItems` maps by id. If the user removes the item while it is still loading:

1. `removeItem` runs. The item has `url: null` and no `bitmap` yet, so nothing is closed or revoked.
2. Decode later succeeds. The success handler creates an object URL and a live `ImageBitmap`.
3. `prev.map` finds no item with that id, so the bitmap and URL are dropped on the floor.

Failure scenario: add a large PNG, click remove on that strip item before it becomes ready, repeat. Tab memory grows; bitmaps stay open.

A fix must ignore stale decode results (item gone or generation changed), `bitmap.close()`, and avoid creating an object URL for a removed id. Encode already skips work when `itemsRef.current` no longer contains the id; decode success does not.

### No pre-decode oversized file byte cap (`src/lib/load.ts`)

`decodeFile` checks type/extension, rejects `file.size === 0`, then calls `createImageBitmap`. The 80 MP limit (`MAX_PIXELS = 80_000_000`) runs only after decode, and then `bitmap.close()`s. There is no maximum `file.size` before decode. A very large compressed file can exhaust memory during decode even when the eventual pixel count would also fail.

A fix must reject oversized files by byte length before `createImageBitmap`, with a clear error, and keep the post-decode pixel cap.

### 32-bit ZIP bounds (`src/lib/zip.ts`)

`createZip` writes classic ZIP32: `setUint32` for CRC, sizes, local-header offsets, central-directory size, and central-directory offset. Entry count is `setUint16`. There is no ZIP64 and no check that `offset`, entry size, or archive size fit in 32 bits (or that entry count fits in 16 bits). Past those bounds the writer would wrap and emit a corrupt archive.

A fix must refuse archives that exceed ZIP32 limits (or implement ZIP64) and cover the refusal with a unit test. `src/lib/zip.test.ts` today checks CRC, signatures, and `zipByteLength`; it does not assert overflow refusal.

## PR evidence requirements

Every P1 fix must include all of the following before merge or deploy:

1. **Reproducible failure scenario** — steps, inputs, and the observed bad result on current `main` (or the PR base).
2. **Failure-path regression test** — an automated test that fails before the fix and passes after (Vitest and/or Playwright, using existing runners).
3. **Full user-journey verification evidence** — batch load, crop/resize/settings, and ZIP export still work for the affected path. Use the commands in this file; attach command output or equivalent notes.
4. **Independent QA (Kojo)** — a reviewer other than the author exercises the journey and the failure path.
5. **Explicit Gate 2 owner approval** — recorded on the PR. Do not merge or deploy without it.

Also required on every PR:

- Single concern against `main`.
- Short Impact & Test Summary: what changed, which checks verify it, what stayed untouched.
- No credentials, tokens, secrets, or customer PII.
- Docs-only PRs confirm zero app/config files changed.

Leave PRs open and unmerged until Kojo QA and Gate 2 owner approval are both done.
