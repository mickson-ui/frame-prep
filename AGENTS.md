# Frame Prep — agent index

Operating rules for coding agents working in `mickson-ui/frame-prep`. Read this file first, then the four docs it points to. Every path, script, and constraint below is taken from this repository.

## Read next

| Doc | Use it for |
| --- | --- |
| [`docs/PRODUCT.md`](docs/PRODUCT.md) | What Frame Prep is, core journeys, non-goals, $0-tier boundary |
| [`docs/DESIGN.md`](docs/DESIGN.md) | Brand, UI craft, feedback, accessibility |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Privacy, ZIP names, storage, memory, secrets |
| [`docs/VERIFY.md`](docs/VERIFY.md) | Exact test/build commands, known failure modes, PR evidence, Gate 2 |

Human-facing product notes also live in [`README.md`](README.md). This repo has no `BRAND.md`.

## What this repo is

Frame Prep is a client-side image prep tool by miksík. It crops a batch of screenshots in the browser, previews phone and desktop case-study layouts, and exports JPG, WebP, PNG, or a ZIP. Decode, crop, encode, and ZIP creation all run in the tab. Images are never uploaded. Re-encoding strips source metadata such as EXIF and GPS.

Live site: [https://frame-prep.vercel.app/](https://frame-prep.vercel.app/)

## Repo layout

```
AGENTS.md                 This index
README.md                 Product usage, local run, tested browsers
LICENSE                   MIT
index.html                App shell and sharing metadata
package.json              Scripts and dependencies
vite.config.ts            Dev/preview port 5199; Vitest includes src/**/*.test.ts
playwright.config.ts      E2E against production build on port 5299
tsconfig.json             App TypeScript
tsconfig.e2e.json         E2E TypeScript
src/main.tsx              React mount
src/App.tsx               Batch state, decode, encode, ZIP download, maker credit
src/styles.css            Dark utility workspace
src/types.ts              Item / encode types
src/components/           Crop, preview, export, strip, enlargement dialog
src/lib/load.ts           Accept PNG/JPEG/WebP; decode; 80 MP cap after decode
src/lib/crop.ts           Crop geometry
src/lib/render.ts         Canvas render, JPG/PNG/WebP encode, EXIF strip, download
src/lib/webpWasm.ts       Bundled @jsquash/webp fallback (same host, no CDN)
src/lib/presets.ts        WhatsApp, Portfolio, Reel Cover, Custom size
src/lib/exportSettings.ts Allowlisted localStorage for export settings
src/lib/names.ts          Single-download and default ZIP names
src/lib/zip.ts            STORE ZIP writer; plain entry-name checks
src/lib/zipNames.ts       Prefix validation and ZIP entry planning
src/lib/*.test.ts         Vitest unit tests
e2e/*.spec.ts             14 Playwright specs
scripts/                  Sample generation, export verification, Safari check
public/                   Favicon, logo, OG image
docs/demo.gif             README demo
docs/PRODUCT.md           Product
docs/DESIGN.md            Design
docs/SECURITY.md          Security
docs/VERIFY.md            Verification
```

There is no backend, no `vercel.json`, no `.github/` workflows, and no environment-variable contract. `.gitignore` excludes `.env` and `.env.*`.

## $0 tier and local-processing invariant

Keep Frame Prep on the $0 tier:

- No new paid or hosted service, analytics, account system, or upload endpoint.
- No new runtime dependency, environment variable, or HTTP header/config change unless a later, separately scoped PR is approved.
- Image bytes stay in the browser. The WebP fallback loads `@jsquash/webp` from the same origin (`src/lib/webpWasm.ts`); pixels are still encoded locally.
- `localStorage` may remember only the allowlisted export settings in `src/lib/exportSettings.ts`. Images, crops, filenames, and enlargement approvals stay in memory and clear on reload.

A docs-only change such as this operating-system set must not add app code, config, dependencies, env vars, or headers.

## Brand rules

- Credit the maker as **by miksík**: lowercase, with the accented `í`. The live control is the top-bar link in `src/App.tsx` to `https://bymiksik.com`.
- The product name in UI and metadata is **Frame Prep**. The heading shows the mark (`public/frameprep-logo.svg`) with accessible name `Frame Prep`; `e2e/brand.spec.ts` checks that the visible wordmark text is empty.
- Keep the dark utility workspace in `src/styles.css`. Details: [`docs/DESIGN.md`](docs/DESIGN.md).

## Single-concern PR discipline

- One concern per pull request against `main`.
- Docs-only PRs change documentation files only. App source, tests, `package.json`, lockfile, Vite/Playwright/TypeScript config, and headers stay untouched.
- Do not mix a product fix, a design change, and a docs rewrite in the same PR.
- Never commit credentials, tokens, secrets, or customer images / PII.
- Never invent commands or file paths. Use the scripts in `package.json` and the paths in this repo.

## Gate 2 approval

Do not merge or deploy without explicit Gate 2 owner approval. Independent QA is Kojo. Leave the PR open until that approval is recorded. Full evidence rules: [`docs/VERIFY.md`](docs/VERIFY.md).

## Local verification

Use Node.js 24 LTS, as `README.md` specifies.

```sh
npm ci
npm test
npm run build
npm audit
```

End-to-end (needs Google Chrome, generated samples, and Python 3 with Pillow):

```sh
npm run samples
npx playwright install webkit
npm run test:e2e
npm run verify:exports
python3 scripts/verify_zip_names.py
```

`npm run test:e2e` builds the production app and serves it on port 5299 (`playwright.config.ts`). All 14 specs under `e2e/` are listed in [`docs/VERIFY.md`](docs/VERIFY.md).

Local app:

```sh
npm run dev
```

Open [http://localhost:5199](http://localhost:5199). Production output is `dist/` via `npm run build` and `npm run preview`. No environment variables are required.
