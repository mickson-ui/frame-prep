import { expect, test, type Download, type Page } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';

// ZIP filenames: "Keep original names" (default) vs "Use a prefix".
// All fixtures are synthetic: drawn on a canvas in the page, then padded where an
// export must come out smaller than its original.

type Format = 'png' | 'webp';

async function bytes(download: Download) {
  return readFile((await download.path())!);
}

/** Parse a STORE archive: every local header, CRC, central directory and end record must agree. */
function entries(archive: Buffer) {
  const result = new Map<string, Buffer>();
  let i = 0;
  while (archive.readUInt32LE(i) === 0x04034b50) {
    expect(archive.readUInt16LE(i + 8)).toBe(0);
    const crc = archive.readUInt32LE(i + 14);
    const length = archive.readUInt32LE(i + 18);
    const endName = i + 30 + archive.readUInt16LE(i + 26);
    const start = endName + archive.readUInt16LE(i + 28);
    const name = archive.toString('utf8', i + 30, endName);
    const data = archive.subarray(start, start + length);
    expect(crc32(data) >>> 0, `CRC of ${name}`).toBe(crc);
    expect(result.has(name), `duplicate entry ${name}`).toBe(false);
    result.set(name, Buffer.from(data));
    i = start + length;
  }
  const central: string[] = [];
  while (archive.readUInt32LE(i) === 0x02014b50) {
    const n = archive.readUInt16LE(i + 28);
    central.push(archive.toString('utf8', i + 46, i + 46 + n));
    i += 46 + n + archive.readUInt16LE(i + 30) + archive.readUInt16LE(i + 32);
  }
  expect(central).toEqual([...result.keys()]);
  expect(archive.readUInt32LE(i)).toBe(0x06054b50);
  expect(archive.readUInt16LE(i + 10)).toBe(result.size);
  expect(i + 22).toBe(archive.length);
  return result;
}

const outDir = (project: string, label: string) => `test-output/zip-names-${project}-${label}`;

/** Saves the archive and what the UI promised, for an independent check with Python's zipfile. */
async function keep(project: string, label: string, file: string, raw: Buffer, promised: { bytes: number; names: string[] }) {
  const dir = outDir(project, label);
  await mkdir(dir, { recursive: true });
  await writeFile(`${dir}/${file}`, raw);
  await writeFile(`${dir}/${file}.promised.json`, JSON.stringify(promised, null, 2));
}

/** Fails per-file encoding for canvases that are solid magenta, for both the native and the bundled WebP path. */
async function failMagenta(page: Page) {
  await page.addInitScript(() => {
    const read = CanvasRenderingContext2D.prototype.getImageData;
    const magenta = (canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      const [r, g, b] = read.call(ctx, 0, 0, 1, 1).data;
      return r > 245 && g < 10 && b > 245;
    };
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, cb: BlobCallback, type?: string, q?: number) {
      if (this.width > 1 && magenta(this)) return cb(null);
      return toBlob.call(this, cb, type, q);
    };
    CanvasRenderingContext2D.prototype.getImageData = function (this: CanvasRenderingContext2D, ...args: Parameters<typeof read>) {
      const [, , w, h] = args;
      if (w === this.canvas.width && h === this.canvas.height && w > 1 && magenta(this.canvas)) {
        throw new Error('Test: forced encode failure.');
      }
      return read.apply(this, args);
    } as typeof read;
  });
}

async function drawPng(page: Page, w: number, h: number, seed: number, solid?: string) {
  const b64 = await page.evaluate(({ w, h, seed, solid }) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d')!;
    if (solid) {
      c.fillStyle = solid;
      c.fillRect(0, 0, w, h);
    } else {
      const g = c.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, `hsl(${seed * 67} 70% 45%)`);
      g.addColorStop(1, `hsl(${seed * 67 + 120} 70% 60%)`);
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#ffffff';
      c.fillRect(w * 0.3, h * 0.3, w * 0.4, h * 0.2);
    }
    return canvas.toDataURL('image/png').split(',')[1];
  }, { w, h, seed, solid });
  return Buffer.from(b64, 'base64');
}

/** The mixed batch, in this order. "big" files are padded so every export is smaller than its original. */
async function addBatch(page: Page) {
  const pad = (b: Buffer) => Buffer.concat([b, Buffer.alloc(3_000_000)]);
  const files = [
    { name: 'Shot.png', buffer: pad(await drawPng(page, 1600, 1000, 1)) },
    { name: 'Shot.png', buffer: pad(await drawPng(page, 1600, 1000, 2)) }, // duplicate source name
    { name: 'tiny.png', buffer: await drawPng(page, 40, 30, 3) }, // enlarged, and bigger than its original
    { name: 'fail.png', buffer: pad(await drawPng(page, 1600, 1000, 0, '#ff00ff')) }, // export fails
    { name: 'small.png', buffer: pad(await drawPng(page, 600, 400, 4)) }, // enlarged, but smaller
    { name: 'broken.png', buffer: Buffer.from('not really a png') }, // can't be opened
    { name: 'wide.png', buffer: pad(await drawPng(page, 2400, 1600, 5)) },
  ];
  await page.getByTestId('file-input').setInputFiles(files.map((f) => ({ ...f, mimeType: 'image/png' })));
}

async function setup(page: Page, format: Format) {
  await failMagenta(page);
  await page.goto('/');
  await addBatch(page);
  await page.getByTestId('preset-custom').click(); // 1,200 × 800, PNG; enlargement needs consent
  await page.getByTestId(`format-${format}`).click();
  await expect(page.getByTestId(`format-${format}`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('download-zip')).toBeEnabled({ timeout: 60_000 });
  await expect(page.getByTestId('batch-failures')).toContainText('fail.png');
}

const zipBtn = (page: Page) => page.getByTestId('download-zip');
const dialog = (page: Page) => page.getByTestId('upscale-dialog');
const previewNames = (page: Page) => page.getByTestId('zip-preview-item').evaluateAll((els) => els.map((e) => e.textContent));

async function zipVia(page: Page, click: () => Promise<unknown>, promisedBytes: number) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  const raw = await bytes(download);
  expect(raw.length, 'ZIP byte count matches what the UI showed').toBe(promisedBytes);
  return { raw, files: entries(raw), filename: download.suggestedFilename() };
}

async function selectItem(page: Page, name: string, nth = 0) {
  await page.locator(`[data-testid=strip-item][data-name="${name}"] .strip-select`).nth(nth).click();
}

for (const format of ['png', 'webp'] as const) {
  test(`${format.toUpperCase()}: default names, prefix numbering, filters and both enlargement choices`, async ({ page }, info) => {
    test.setTimeout(240_000);
    const ext = format;
    const project = info.project.name;
    await setup(page, format);
    let downloads = 0;
    page.on('download', () => downloads++);

    // ---- Default: "Keep original names", same behaviour as before. ----
    await expect(page.getByTestId('zip-naming-original')).toBeChecked();
    await expect(page.getByTestId('zip-prefix')).toHaveCount(0);
    await expect(page.getByTestId('skip-larger')).not.toBeChecked();
    await zipBtn(page).click();
    await expect(dialog(page)).toContainText('tiny.png');
    await expect(dialog(page)).toContainText('small.png');
    await expect(page.getByTestId('upscale-zip-name')).toHaveCount(0); // names only listed when prefixed
    const defaultSkipBytes = Number(await page.getByTestId('upscale-skip').getAttribute('data-zip-bytes'));
    const defaults = await zipVia(page, () => page.getByTestId('upscale-skip').click(), defaultSkipBytes);
    expect(defaults.filename).toMatch(/^frame-prep_custom-size_3-images_\d{4}-\d{2}-\d{2}\.zip$/);
    expect([...defaults.files.keys()]).toEqual([
      `shot_custom_1200x800.${ext}`, `shot-2_custom_1200x800.${ext}`, `wide_custom_1200x800.${ext}`,
    ]);
    await keep(project, format, 'default-skip.zip', defaults.raw, { bytes: defaultSkipBytes, names: [...defaults.files.keys()] });
    await expect(page.getByTestId('zip-note')).toContainText(`tiny_custom_1200x800.${ext}`);
    await expect(page.getByTestId('zip-note')).not.toContainText('preview');

    // ---- Prefix mode: empty input blocks the ZIP only. ----
    await page.getByTestId('zip-naming-prefix').check();
    const prefix = page.getByTestId('zip-prefix');
    const msg = page.getByTestId('zip-prefix-msg');
    await expect(msg).toContainText('Enter a prefix');
    await expect(prefix).toHaveAttribute('aria-invalid', 'true');
    await expect(zipBtn(page)).toBeDisabled();
    await expect(zipBtn(page)).toHaveText('Fix the prefix to download ZIP');
    await expect(page.getByTestId('download-one')).toBeEnabled();

    // Invalid input is rejected, shown as text, never stripped.
    for (const bad of ['../evil', 'a/b', 'C:\\x', 'café', 'tab\there', 'x'.repeat(61), '<img src=x onerror="window.__xss=1">']) {
      await prefix.fill(bad);
      await expect(msg, bad).toHaveClass(/error-text/);
      await expect(zipBtn(page)).toBeDisabled();
      await expect(page.getByTestId('zip-preview')).toHaveCount(0);
    }
    await expect(msg).toContainText('“<”');
    await expect(page.locator('.zip-naming img')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();

    // A single download still works, under its usual name, while the prefix is invalid.
    await selectItem(page, 'Shot.png', 0);
    const [single] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
    expect(single.suggestedFilename()).toBe(`shot_custom_1200x800.${ext}`);

    // Spaces are trimmed and collapsed into one hyphen.
    await prefix.fill('  my   shots ');
    await expect(page.getByTestId('zip-preview-item').first()).toContainText(`my-shots-01.${ext}`);
    await expect(page.getByTestId('zip-archive-name')).toHaveText('ZIP name: my-shots.zip');

    // ---- "bookstore", larger-export filter OFF: failed export is left out before numbering. ----
    await prefix.fill('bookstore');
    await expect(msg).not.toHaveClass(/error-text/);
    await expect(zipBtn(page)).toBeEnabled();
    expect(await previewNames(page)).toEqual([
      `bookstore-01.${ext} from Shot.png`,
      `bookstore-02.${ext} from Shot.png`,
      `bookstore-03.${ext} from tiny.png · needs your OK to enlarge`,
      `bookstore-04.${ext} from small.png · needs your OK to enlarge`,
      `bookstore-05.${ext} from wide.png`,
    ]);

    // Cancel saves nothing and grants nothing.
    const before = downloads;
    await zipBtn(page).click();
    await expect(page.getByTestId('upscale-zip-name')).toHaveText([`In ZIP as bookstore-03.${ext}`, `In ZIP as bookstore-04.${ext}`]);
    await expect(page.getByTestId('upscale-skip-note')).toContainText('some numbers may be missing');
    await page.getByTestId('upscale-cancel').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(downloads).toBe(before);

    // Leave them out: the rest keep their previewed names, so the numbers have gaps.
    await zipBtn(page).click();
    await expect(dialog(page)).toContainText('tiny.png'); // still asks: Cancel granted nothing
    const skipBytes = Number(await page.getByTestId('upscale-skip').getAttribute('data-zip-bytes'));
    const gaps = await zipVia(page, () => page.getByTestId('upscale-skip').click(), skipBytes);
    expect(gaps.filename).toBe('bookstore.zip');
    expect([...gaps.files.keys()]).toEqual([`bookstore-01.${ext}`, `bookstore-02.${ext}`, `bookstore-05.${ext}`]);
    await keep(project, format, 'prefix-skip-enlarge.zip', gaps.raw, { bytes: skipBytes, names: [...gaps.files.keys()] });
    await expect(page.getByTestId('zip-note')).toContainText(`bookstore-03.${ext}, bookstore-04.${ext}`);
    await expect(page.getByTestId('zip-note')).toContainText('kept the names shown in the preview');
    // Renaming reuses the encoded files: the same bytes as the default-named ZIP.
    expect(gaps.files.get(`bookstore-01.${ext}`)!.equals(defaults.files.get(`shot_custom_1200x800.${ext}`)!)).toBe(true);
    expect(gaps.files.get(`bookstore-05.${ext}`)!.equals(defaults.files.get(`wide_custom_1200x800.${ext}`)!)).toBe(true);

    // ---- Larger-export filter ON: tiny is left out before numbering, so no gap. ----
    await page.getByTestId('skip-larger').check();
    await expect(page.getByTestId('batch-skipped')).toContainText('tiny_custom_1200x800');
    expect(await previewNames(page)).toEqual([
      `bookstore-01.${ext} from Shot.png`,
      `bookstore-02.${ext} from Shot.png`,
      `bookstore-03.${ext} from small.png · needs your OK to enlarge`,
      `bookstore-04.${ext} from wide.png`,
    ]);
    await zipBtn(page).click();
    await expect(dialog(page)).toContainText('small.png'); // "Leave them out" granted nothing either
    await expect(dialog(page)).not.toContainText('tiny.png');
    await expect(page.getByTestId('upscale-zip-name')).toHaveText([`In ZIP as bookstore-03.${ext}`]);
    const filteredBytes = Number(await zipBtn(page).getAttribute('data-zip-bytes'));
    const filtered = await zipVia(page, () => page.getByTestId('upscale-enlarge').click(), filteredBytes);
    expect(filtered.filename).toBe('bookstore.zip');
    expect([...filtered.files.keys()]).toEqual([1, 2, 3, 4].map((n) => `bookstore-0${n}.${ext}`));
    await keep(project, format, 'prefix-filter-on.zip', filtered.raw, { bytes: filteredBytes, names: [...filtered.files.keys()] });

    // ---- Filter OFF again: only tiny still needs consent. Enlarge: full, gap-free ZIP. ----
    await page.getByTestId('skip-larger').uncheck();
    await expect(page.getByTestId('zip-preview-item')).toHaveCount(5);
    await zipBtn(page).click();
    await expect(page.getByTestId('upscale-zip-name')).toHaveText([`In ZIP as bookstore-03.${ext}`]);
    const allBytes = Number(await zipBtn(page).getAttribute('data-zip-bytes'));
    const all = await zipVia(page, () => page.getByTestId('upscale-enlarge').click(), allBytes);
    expect([...all.files.keys()]).toEqual([1, 2, 3, 4, 5].map((n) => `bookstore-0${n}.${ext}`));
    await keep(project, format, 'prefix-all.zip', all.raw, { bytes: allBytes, names: [...all.files.keys()] });
    expect(all.filename).toBe('bookstore.zip');

    // ---- Every entry is byte-identical to that image's single export, which keeps its usual name. ----
    await prefix.fill('bad/name'); // invalid again: single downloads must not care
    const singles: [string, number, string, string][] = [
      ['Shot.png', 0, `shot_custom_1200x800.${ext}`, `bookstore-01.${ext}`],
      ['Shot.png', 1, `shot-2_custom_1200x800.${ext}`, `bookstore-02.${ext}`],
      ['tiny.png', 0, `tiny_custom_1200x800.${ext}`, `bookstore-03.${ext}`],
      ['small.png', 0, `small_custom_1200x800.${ext}`, `bookstore-04.${ext}`],
      ['wide.png', 0, `wide_custom_1200x800.${ext}`, `bookstore-05.${ext}`],
    ];
    for (const [source, nth, singleName, zipEntry] of singles) {
      await selectItem(page, source, nth);
      await expect(page.getByTestId('out-name')).toHaveText(singleName);
      const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
      expect(d.suggestedFilename()).toBe(singleName);
      expect((await bytes(d)).equals(all.files.get(zipEntry)!), `${zipEntry} = ${singleName}`).toBe(true);
    }
    await expect(dialog(page)).toHaveCount(0); // consent given in the ZIP prompt carries over; nothing implicit
    await expect(zipBtn(page)).toBeDisabled();
  });
}

test('All exports excluded: preview says so, ZIP is off, single download still works', async ({ page }) => {
  await page.goto('/');
  // A JPG's headers alone outweigh a 4 × 4 PNG, so both exports come out bigger.
  await page.getByTestId('preset-whatsapp').click();
  await page.getByTestId('file-input').setInputFiles([
    { name: 'one.png', mimeType: 'image/png', buffer: await drawPng(page, 4, 4, 1) },
    { name: 'two.png', mimeType: 'image/png', buffer: await drawPng(page, 4, 4, 2) },
  ]);
  await page.getByTestId('zip-naming-prefix').check();
  await page.getByTestId('zip-prefix').fill('bookstore');
  await expect(page.getByTestId('zip-preview-item')).toHaveCount(2, { timeout: 30_000 });
  await page.getByTestId('skip-larger').check();
  await expect(page.getByTestId('zip-preview')).toContainText('No files will be in the ZIP.');
  await expect(page.getByTestId('download-zip')).toBeDisabled();
  await expect(page.getByTestId('batch-skipped')).toContainText('Turn off');
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
  expect(d.suggestedFilename()).toBe('one_original_4x4.jpg');
});

test('Keyboard only, with a 60-character prefix and no clipping', async ({ page, browserName }, info) => {
  await page.goto('/');
  await page.getByTestId('preset-portfolio').click();
  const big = async (seed: number) => Buffer.concat([await drawPng(page, 1600, 1000, seed), Buffer.alloc(2_000_000)]);
  await page.getByTestId('file-input').setInputFiles([
    { name: 'a.png', mimeType: 'image/png', buffer: await big(1) },
    { name: 'b.png', mimeType: 'image/png', buffer: await big(2) },
  ]);
  await expect(page.getByTestId('download-zip')).toBeEnabled({ timeout: 30_000 });

  // Arrow keys move between the two naming choices, as native radios do.
  await page.getByTestId('zip-naming-original').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('zip-naming-prefix')).toBeChecked();
  const ring = (sel: string) => page.locator(sel).evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(await ring('.zip-naming .segmented label.is-on')).not.toBe('none');

  await page.keyboard.press('Tab');
  await expect(page.getByTestId('zip-prefix')).toBeFocused();
  const long = 'Bookstore_Case_Study-'.padEnd(60, 'x');
  await page.keyboard.type(long);
  await expect(page.getByTestId('zip-preview-item')).toHaveText([`${long}-01.webp from a.png`, `${long}-02.webp from b.png`]);

  await page.keyboard.press('Tab');
  await expect(page.locator('.zip-preview-list')).toBeFocused();
  expect(await ring('.zip-preview-list')).not.toBe('none');
  // Safari's default Tab skips buttons; Option+Tab reaches them (WebKit maps Alt to Option).
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(page.getByTestId('download-zip')).toBeFocused();

  // Nothing overflows sideways, and every new control sits inside the viewport.
  const layout = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [...document.querySelectorAll<HTMLElement>('.zip-naming, .zip-naming *, [data-testid=download-zip]')]
      .filter((el) => el.offsetParent && el.tagName !== 'INPUT') // radio inputs are invisible overlays
      .filter((el) => { const r = el.getBoundingClientRect(); return r.left < -0.5 || r.right > vw + 0.5; })
      .map((el) => el.className || el.tagName);
    const clipped = [...document.querySelectorAll<HTMLElement>('.zip-naming .segmented label span, .zip-preview-list li, #zip-prefix-msg')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent);
    return { scroll: document.scrollingElement!.scrollWidth - vw, out, clipped };
  });
  expect(layout).toEqual({ scroll: 0, out: [], clipped: [] });
  if (info.project.use.hasTouch) {
    for (const sel of ['.zip-naming .segmented label', '#zip-prefix']) {
      const heights = await page.locator(sel).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      for (const h of heights) expect(h, sel).toBeGreaterThanOrEqual(43.5);
    }
  }
  await page.locator('.zip-naming').screenshot({ path: `${outDir(info.project.name, 'keyboard')}/zip-naming.png` });

  const promised = Number(await page.getByTestId('download-zip').getAttribute('data-zip-bytes'));
  const [d] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  const raw = await bytes(d);
  expect(raw.length).toBe(promised);
  expect([...entries(raw).keys()]).toEqual([`${long}-01.webp`, `${long}-02.webp`]);
});
