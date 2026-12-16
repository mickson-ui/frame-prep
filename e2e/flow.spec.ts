import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const S = resolve('samples');
const FILES = [
  'portrait-mobile.png',
  'wide-dashboard.png',
  'transparent-ui.png',
  'dup-a/screen.png',
  'dup-b/screen.png',
  'small-card.png',
  'broken.png',
  'notes.txt',
  'photo-wide.jpg',
  'already.webp',
].map((f) => join(S, f));

const item = (page: Page, name: string, nth = 0) => page.locator(`[data-testid=strip-item][data-name="${name}"]`).nth(nth);
const cropOf = async (page: Page) => (await page.getByTestId('crop-stage').getAttribute('data-crop'))!.split(',').map(Number);

async function select(page: Page, name: string, nth = 0) {
  await item(page, name, nth).locator('.strip-select').click();
  await expect(item(page, name, nth)).toHaveClass(/is-active/);
}

/**
 * Make Chrome's canvas behave like Safari's: asked for image/webp, it quietly
 * returns PNG from both toBlob and toDataURL. Other formats are untouched.
 */
function forceSafariLikeCanvas(page: Page, which: 'both' | 'toBlob' = 'both') {
  return page.addInitScript((which) => {
    const P = HTMLCanvasElement.prototype;
    const toBlob = P.toBlob;
    P.toBlob = function (this: HTMLCanvasElement, cb: BlobCallback, type?: string, q?: number) {
      return toBlob.call(this, cb, type === 'image/webp' ? 'image/png' : type, q);
    };
    if (which === 'both') {
      const toDataURL = P.toDataURL;
      P.toDataURL = function (this: HTMLCanvasElement, type?: string, q?: number) {
        return toDataURL.call(this, type === 'image/webp' ? 'image/png' : type, q);
      };
    }
  }, which);
}

async function waitEncoded(page: Page) {
  await expect(page.getByTestId('out-size')).not.toHaveAttribute('data-bytes', '', { timeout: 20_000 });
}

for (const encoder of ['native', 'wasm'] as const) {
test(`add → crop → preview → export (single + ZIP) · ${encoder === 'native' ? "browser's encoder" : 'forced fallback encoder'}`, async ({ page }, info) => {
  const outDir = resolve('test-output', info.project.name + (encoder === 'wasm' ? '-fallback' : ''));
  mkdirSync(outDir, { recursive: true });
  const shot = (n: string) => page.screenshot({ path: join(outDir, `${n}.png`) });
  if (encoder === 'wasm') await forceSafariLikeCanvas(page);
  const wasmRequests: string[] = [];
  const foreignRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('.wasm')) wasmRequests.push(r.url());
    if (!/^(http:\/\/localhost:5299\/|data:|blob:)/.test(r.url())) foreignRequests.push(r.url());
  });

  await page.goto('/');
  // Opens straight into the workspace.
  await expect(page.getByText('Drop images here')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download WebP' })).toBeDisabled();
  await shot('00-empty');

  await page.getByTestId('file-input').setInputFiles(FILES);
  await expect(page.getByTestId('strip-item')).toHaveCount(10);
  await expect(page.locator('[data-testid=strip-item][data-status=loading]')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('[data-testid=strip-item][data-status=ready]')).toHaveCount(8);
  await expect(item(page, 'broken.png')).toHaveAttribute('data-status', 'error');
  await expect(item(page, 'notes.txt')).toHaveAttribute('data-status', 'error');
  await expect(item(page, 'notes.txt').getByTestId('item-error')).toContainText('Not a PNG, JPG or WebP');
  await expect(item(page, 'broken.png').getByTestId('item-error')).toContainText("Couldn't decode");
  await expect(item(page, 'portrait-mobile.png')).toContainText('1170 × 2532');
  await expect(item(page, 'wide-dashboard.png')).toContainText('3200 × 1400');

  // ---- Portrait: 16:9 chosen by keyboard on the radio group ----
  await expect(item(page, 'portrait-mobile.png')).toHaveClass(/is-active/);
  await page.getByRole('radio', { name: 'Original', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: '16:9' })).toBeChecked();
  expect(await cropOf(page)).toEqual([0, 937, 1170, 658]);

  // Keyboard on the crop area: zoom in 3×, move up with Shift+Arrow.
  await page.getByTestId('crop-stage').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('+');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Shift+ArrowUp');
  const kb = await cropOf(page);
  expect(kb[2]).toBe(Math.round(1170 / 1.331)); // 3 × 10% zoom
  expect(kb[1]).toBeLessThan(937);
  // '0' resets position/zoom (keeps aspect), Reset button resets everything.
  await page.keyboard.press('0');
  expect(await cropOf(page)).toEqual([0, 937, 1170, 658]);
  for (let i = 0; i < 3; i++) await page.keyboard.press('+');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Shift+ArrowUp');
  // Pointer drag moves the frame further up.
  const box = (await page.getByTestId('crop-stage').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 10, cy - 40, { steps: 5 });
  await page.mouse.up();
  const portraitCrop = await cropOf(page);
  expect(portraitCrop[1]).toBeLessThan(kb[1]);
  expect(portraitCrop[0]).toBeGreaterThan(kb[0]);
  await shot('01-portrait-crop');

  // ---- Wide: 1:1 by click, then wheel zoom ----
  await select(page, 'wide-dashboard.png');
  await page.locator('.segmented label', { hasText: '1:1' }).click();
  expect(await cropOf(page)).toEqual([900, 0, 1400, 1400]);
  if (info.project.name.startsWith('phone')) {
    await page.locator('#zoom').focus(); // no wheel on touch devices
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  } else {
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, -200);
  }
  await expect.poll(async () => (await cropOf(page))[2]).toBeLessThan(1400);
  await page.locator('#pos-x').focus();
  await page.keyboard.press('Home'); // far left
  const wideCrop = await cropOf(page);
  expect(wideCrop[0]).toBe(0);
  await shot('02-wide-crop');

  // Crop is kept per image when switching.
  await select(page, 'portrait-mobile.png');
  expect(await cropOf(page)).toEqual(portraitCrop);
  await select(page, 'wide-dashboard.png');
  expect(await cropOf(page)).toEqual(wideCrop);

  // ---- Transparent: zoom via slider keys, 4:3 ----
  await select(page, 'transparent-ui.png');
  await page.locator('.segmented label', { hasText: '4:3' }).click();
  await page.locator('#zoom').focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
  await page.locator('#pos-y').focus();
  await page.keyboard.press('Home'); // top
  // ---- Duplicate A gets the same aspect + position as B, so filenames collide ----
  await select(page, 'screen.png', 0);
  await page.locator('.segmented label', { hasText: '9:16' }).click();
  await page.locator('#pos-x').focus();
  await page.keyboard.press('End');
  // ---- Duplicate B: 9:16, slider to the right end ----
  await select(page, 'screen.png', 1);
  await page.locator('.segmented label', { hasText: '9:16' }).click();
  await page.locator('#pos-x').focus();
  await page.keyboard.press('End');
  expect(await cropOf(page)).toEqual([1600 - 563, 0, 563, 1000]) // 1000*9/16 = 562.5 → 563;
  // Reset button restores original framing.
  await page.getByRole('button', { name: 'Reset crop' }).click();
  expect(await cropOf(page)).toEqual([0, 0, 1600, 1000]);
  await page.locator('.segmented label', { hasText: '9:16' }).click();
  await page.locator('#pos-x').focus();
  await page.keyboard.press('End');

  // ---- Export settings ----
  await page.getByTestId('width-1200').click();
  await page.locator('#quality').fill('75');
  await expect(page.locator('label[for=quality]')).toContainText('75');

  // ---- Previews of the portrait crop ----
  await select(page, 'portrait-mobile.png');
  await waitEncoded(page);
  for (const mode of ['phone', 'desktop'] as const) {
    await page.getByRole('button', { name: mode === 'phone' ? 'Phone preview' : 'Desktop preview' }).click();
    const img = page.getByTestId(`preview-${mode}`).getByTestId('preview-img');
    await expect(img).toBeVisible();
    const nat = await img.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight]);
    expect(nat).toEqual([portraitCrop[2], portraitCrop[3]]); // 900 wide < 1200 → native
    await shot(`03-preview-${mode}`);
  }
  // Crop survives switching images while in preview mode.
  await select(page, 'wide-dashboard.png');
  await select(page, 'portrait-mobile.png');
  await page.getByRole('button', { name: 'Crop', exact: true }).click();
  expect(await cropOf(page)).toEqual(portraitCrop);

  // ---- Collect expectations for every ready image ----
  const manifest: Record<string, unknown>[] = [];
  const readyItems = page.locator('[data-testid=strip-item][data-status=ready]');
  const n = await readyItems.count();
  for (let i = 0; i < n; i++) {
    await readyItems.nth(i).locator('.strip-select').click();
    await waitEncoded(page);
    manifest.push({
      source: await readyItems.nth(i).getAttribute('data-name'),
      sourceIndex: i,
      crop: (await page.getByTestId('crop-stage').getAttribute('data-crop'))!.split(',').map(Number),
      out: (await page.getByTestId('out-dims').innerText()).split('×').map((s) => Number(s.trim())),
      bytes: Number(await page.getByTestId('out-size').getAttribute('data-bytes')),
      filename: await page.getByTestId('out-name').innerText(),
      encoder: await page.getByTestId('out-encoder').getAttribute('data-encoder'),
    });
  }
  expect(manifest.map((m) => m.encoder)).toEqual(manifest.map(() => encoder));
  // The fallback is lazy: only fetched when needed, only from this origin, nothing else leaves the page.
  if (encoder === 'native') expect(wasmRequests).toEqual([]);
  else expect(wasmRequests.length).toBe(1);
  expect(wasmRequests.every((u) => u.startsWith('http://localhost:5299/assets/'))).toBe(true);
  expect(foreignRequests).toEqual([]);

  // ---- Single download (portrait) ----
  await select(page, 'portrait-mobile.png');
  await waitEncoded(page);
  await shot('04-ready-to-export');
  const [single] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
  const singleName = single.suggestedFilename();
  await single.saveAs(join(outDir, 'single', singleName));

  // ---- ZIP ----
  const zipBtn = page.getByTestId('download-zip');
  await expect(zipBtn).toBeEnabled({ timeout: 30_000 });
  await expect(zipBtn).toContainText('8 files');
  const [zip] = await Promise.all([page.waitForEvent('download'), zipBtn.click()]);
  await zip.saveAs(join(outDir, zip.suggestedFilename()));

  const names = manifest.map((m) => m.filename);
  expect(names).toContain('screen_9x16_563x1000.webp');
  expect(names).toContain('screen-2_9x16_563x1000.webp');
  writeFileSync(
    join(outDir, 'manifest.json'),
    JSON.stringify({ samples: S, single: singleName, zip: zip.suggestedFilename(), encoder, items: manifest }, null, 2),
  );
});
}

test('keyboard: Tab reaches crop area, controls and export', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles([join(S, 'wide-dashboard.png')]);
  await expect(page.locator('[data-testid=strip-item][data-status=ready]')).toHaveCount(1);
  await expect(page.getByTestId('download-one')).toBeEnabled({ timeout: 20_000 });
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    const id = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el?.dataset.testid || el?.id || el?.getAttribute('aria-label') || el?.textContent?.trim().slice(0, 30) || '';
    });
    seen.add(id);
  }
  for (const want of ['crop-stage', 'zoom', 'width-1200', 'width-custom', 'quality', 'download-one']) expect([...seen]).toContain(want);
  // Download via keyboard.
  await page.getByTestId('download-one').focus();
  await expect(page.getByTestId('download-one')).toBeEnabled({ timeout: 20_000 });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  expect(dl.suggestedFilename()).toBe('wide-dashboard_original_1920x840.webp'); // Portfolio preset: max 1,920 px
});

test('browser claims WebP but toBlob returns PNG: falls back, still saves real WebP', async ({ page }) => {
  await forceSafariLikeCanvas(page, 'toBlob');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles([join(S, 'small-card.png')]);
  await expect(page.getByTestId('out-encoder')).toHaveAttribute('data-encoder', 'wasm', { timeout: 20_000 });
  await expect(page.getByTestId('webp-unsupported')).toHaveCount(0);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
  expect(dl.suggestedFilename()).toBe('small-card_original_600x400.webp');
  const head = readFileSync((await dl.path())!).subarray(0, 12).toString('latin1');
  expect(head.slice(0, 4) + head.slice(8)).toBe('RIFFWEBP');
});

test('no WebP anywhere (fallback blocked): clear error, nothing can be saved', async ({ page }) => {
  await forceSafariLikeCanvas(page);
  await page.route('**/*.wasm', (r) => r.abort());
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles([join(S, 'small-card.png')]);
  await expect(page.getByTestId('webp-unsupported')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('webp-unsupported')).toContainText("WebP encoding isn't available");
  await expect(page.getByTestId('encode-error')).toBeVisible();
  await expect(page.getByTestId('download-one')).toBeDisabled();
  await expect(page.getByTestId('download-zip')).toBeDisabled();
  expect(downloads).toBe(0);
});

test('layout: workspace order and no horizontal overflow', async ({ page }, info) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles([join(S, 'portrait-mobile.png'), join(S, 'wide-dashboard.png')]);
  await expect(page.locator('[data-testid=strip-item][data-status=ready]')).toHaveCount(2);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const r = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
  const stage = await r('.stage');
  const crop = await r('#crop-title');
  const strip = await r('.strip');
  const exp = await r('#export-title');
  if (info.project.name.startsWith('phone')) {
    // Canvas first, then essential crop controls, then images, then export.
    expect(stage.y).toBeLessThan(crop.y);
    expect(crop.y).toBeLessThan(strip.y);
    expect(strip.y).toBeLessThan(exp.y);
    expect(stage.height).toBeGreaterThan(400);
  } else {
    // Strip left, canvas centre, settings right.
    expect(strip.x).toBeLessThan(stage.x);
    expect(stage.x + stage.width).toBeLessThanOrEqual(crop.x);
    expect(stage.width).toBeGreaterThan(page.viewportSize()!.width * 0.5); // 920 px at 1,440; 620 px at 1,180
  }
  await page.screenshot({ path: join('test-output', info.project.name, 'layout-full.png'), fullPage: true });
});
