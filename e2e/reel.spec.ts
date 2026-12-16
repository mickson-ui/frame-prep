import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Stage 2: Reel Cover (exact 1080 × 1920), upscale consent, before/after sizes and batch totals.
const S = resolve('samples');
const NAMES = ['portrait-mobile.png', 'rotated-exif6.jpg', 'small-card.png', 'transparent-ui.png'];
const FILES = NAMES.map((f) => join(S, f));

const item = (page: Page, name: string) => page.locator(`[data-testid=strip-item][data-name="${name}"]`);
const cropOf = async (page: Page) => (await page.getByTestId('crop-stage').getAttribute('data-crop'))!.split(',').map(Number);
const allCrops = (page: Page) =>
  page.locator('[data-testid=strip-item][data-status=ready]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.crop));
async function select(page: Page, name: string) {
  await item(page, name).locator('.strip-select').click();
  await expect(item(page, name)).toHaveClass(/is-active/);
}
async function encodedHere(page: Page) {
  await expect(page.getByTestId('out-size')).not.toHaveAttribute('data-bytes', '', { timeout: 30_000 });
}

async function manifestFor(page: Page, encoder = 'native') {
  const items: Record<string, unknown>[] = [];
  for (const [i, name] of NAMES.entries()) {
    await select(page, name);
    await encodedHere(page);
    items.push({
      source: name,
      sourceIndex: i,
      crop: await cropOf(page),
      out: (await page.getByTestId('out-dims').innerText()).split('×').map((s) => Number(s.trim())),
      bytes: Number(await page.getByTestId('out-size').getAttribute('data-bytes')),
      filename: await page.getByTestId('out-name').innerText(),
      encoder,
      upscale: (await page.getByTestId('upscale-warning').count()) > 0,
    });
  }
  return items;
}

test('Reel Cover: exact 1080 × 1920, focal point, consent before enlarging, sizes and totals', async ({ page }, info) => {
  const out = resolve('test-output', info.project.name + '-reel');
  mkdirSync(join(out, 'single'), { recursive: true });
  let downloads = 0;
  page.on('download', () => downloads++);

  await page.goto('/');
  await expect(page.getByText('Drop images here')).toBeVisible();
  await page.getByTestId('file-input').setInputFiles(FILES);
  await expect(page.locator('[data-testid=strip-item][data-status=ready]')).toHaveCount(4, { timeout: 20_000 });

  // A regular crop that must survive Reel Cover.
  await select(page, 'portrait-mobile.png');
  await page.locator('.segmented label', { hasText: '16:9' }).click();
  const regular = await allCrops(page);

  // ---- Reel Cover: one click ----
  await page.getByTestId('preset-reel').click();
  await expect(page.getByTestId('preset-reel')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('locked-size')).toContainText('1,080 × 1,920 px');
  await expect(page.getByTestId('width-custom')).toHaveCount(0);
  await expect(page.getByTestId('width-1200')).toHaveCount(0);
  await expect(page.locator('#max-width')).toHaveCount(0); // size is locked, not editable
  await expect(page.getByTestId('format-jpeg')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#quality')).toHaveValue('82');
  await expect(page.getByTestId('download-one')).toHaveText('Download JPG');
  await expect(page.getByTestId('reel-note')).toBeVisible();
  await expect(page.getByRole('radio', { name: '16:9' })).toHaveCount(0); // aspect locked to 9:16

  // Normal portrait: fills the frame at 9:16, only reduced, no prompt.
  await select(page, 'portrait-mobile.png');
  expect(await cropOf(page)).toEqual([0, 226, 1170, 2080]);
  await expect(page.getByTestId('out-dims')).toHaveText('1080 × 1920');
  await expect(page.getByTestId('orig-dims')).toHaveText('1170 × 2532');
  await expect(page.getByTestId('upscale-warning')).toHaveCount(0);
  // Focal point: move to the top of the screen.
  await page.locator('#pos-y').focus();
  await page.keyboard.press('Home');
  expect(await cropOf(page)).toEqual([0, 0, 1170, 2080]);
  await encodedHere(page);
  await expect(page.getByTestId('out-change')).toBeVisible();
  const [portrait] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
  expect(portrait.suggestedFilename()).toBe('portrait-mobile_reel_1080x1920.jpg');
  await expect(page.getByTestId('upscale-dialog')).toHaveCount(0);
  await portrait.saveAs(join(out, 'single', portrait.suggestedFilename()));

  // Small image: crop 225 × 400 must be enlarged 4.80×, so the warning shows and download asks first.
  await select(page, 'small-card.png');
  expect(await cropOf(page)).toEqual([188, 0, 225, 400]);
  await expect(page.getByTestId('upscale-warning')).toContainText('enlarged 4.80×');
  await expect(page.getByTestId('allow-upscale')).not.toBeChecked();
  await encodedHere(page);
  const before = downloads;

  // Cancel: nothing saved.
  await page.getByTestId('download-one').click();
  await expect(page.getByTestId('upscale-dialog')).toBeVisible();
  await expect(page.getByTestId('upscale-list')).toContainText('225 × 400 → 1,080 × 1,920 · 4.80× larger');
  await page.getByTestId('upscale-cancel').click();
  await expect(page.getByTestId('upscale-dialog')).toHaveCount(0);
  // Esc also cancels.
  await page.getByTestId('download-one').click();
  await expect(page.getByTestId('upscale-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('upscale-dialog')).toHaveCount(0);
  // Choose another image: moves to an image that needs no enlarging.
  await page.getByTestId('download-one').click();
  await page.getByTestId('upscale-choose').click();
  await expect(page.getByTestId('upscale-dialog')).toHaveCount(0);
  await expect(item(page, 'small-card.png')).not.toHaveClass(/is-active/);
  await expect(page.getByTestId('upscale-warning')).toHaveCount(0);
  expect(downloads).toBe(before);

  // Enlarge and download: explicit opt-in, recorded on the image.
  await select(page, 'small-card.png');
  await page.getByTestId('download-one').click();
  const [small] = await Promise.all([page.waitForEvent('download'), page.getByTestId('upscale-enlarge').click()]);
  expect(small.suggestedFilename()).toBe('small-card_reel_1080x1920.jpg');
  await small.saveAs(join(out, 'single', small.suggestedFilename()));
  await expect(page.getByTestId('allow-upscale')).toBeChecked();
  // The file grew a lot: say so.
  await expect(page.getByTestId('out-change')).toHaveAttribute('data-bigger', 'true');
  await expect(page.getByTestId('out-change')).toContainText('bigger than the original');

  // Changing that crop withdraws consent.
  await page.getByTestId('crop-stage').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('allow-upscale')).not.toBeChecked();
  await page.keyboard.press('ArrowLeft');
  await page.getByTestId('allow-upscale').check(); // opt in again from the panel

  // ---- Batch totals from real bytes ----
  const zipBtn = page.getByTestId('download-zip');
  await expect(zipBtn).toBeEnabled({ timeout: 60_000 });
  const reelManifest = await manifestFor(page);
  const sumOut = reelManifest.reduce((a, m) => a + (m.bytes as number), 0);
  const sumOrig = FILES.reduce((a, f) => a + statSync(f).size, 0);
  await expect(page.getByTestId('batch-export')).toHaveAttribute('data-bytes', String(sumOut));
  await expect(page.getByTestId('batch-original')).toHaveAttribute('data-bytes', String(sumOrig));
  await expect(page.getByTestId('batch-bigger')).toContainText('small-card.png');
  await expect(page.getByTestId('batch-consent')).toContainText('1 image would be enlarged'); // transparent-ui

  // ZIP: transparent-ui (crop 506 × 900) still needs consent. Leave it out first…
  await zipBtn.click();
  await expect(page.getByTestId('upscale-list')).toContainText('transparent-ui.png');
  await expect(page.getByTestId('upscale-list')).not.toContainText('small-card.png'); // already allowed
  const [zip3] = await Promise.all([page.waitForEvent('download'), page.getByTestId('upscale-skip').click()]);
  expect(zip3.suggestedFilename()).toMatch(/^frame-prep_reel-cover_3-images_/);
  // …then enlarge it too.
  await zipBtn.click();
  const [zip4] = await Promise.all([page.waitForEvent('download'), page.getByTestId('upscale-enlarge').click()]);
  expect(zip4.suggestedFilename()).toMatch(/^frame-prep_reel-cover_4-images_/);
  await zip4.saveAs(join(out, zip4.suggestedFilename()));
  writeFileSync(
    join(out, 'manifest.json'),
    JSON.stringify({ samples: S, single: small.suggestedFilename(), zip: zip4.suggestedFilename(), encoder: 'native', items: reelManifest }, null, 2),
  );
  const reelCrops = await allCrops(page);

  // ---- WebP toggle (stays exact) ----
  await page.getByTestId('format-webp').click();
  await select(page, 'portrait-mobile.png');
  await expect(page.getByTestId('out-name')).toHaveText('portrait-mobile_reel_1080x1920.webp');
  await expect(page.getByTestId('out-dims')).toHaveText('1080 × 1920');
  await expect(page.getByTestId('download-one')).toHaveText('Download WebP');
  const outW = resolve('test-output', info.project.name + '-reel-webp');
  mkdirSync(join(outW, 'single'), { recursive: true });
  const webpManifest = await manifestFor(page);
  await select(page, 'portrait-mobile.png');
  const [wSingle] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
  await wSingle.saveAs(join(outW, 'single', wSingle.suggestedFilename()));
  const [wZip] = await Promise.all([page.waitForEvent('download'), zipBtn.click()]); // everything already allowed
  await wZip.saveAs(join(outW, wZip.suggestedFilename()));
  writeFileSync(
    join(outW, 'manifest.json'),
    JSON.stringify({ samples: S, single: wSingle.suggestedFilename(), zip: wZip.suggestedFilename(), encoder: 'native', items: webpManifest }, null, 2),
  );
  await page.screenshot({ path: join(out, 'reel-panel.png') });

  // ---- Presets never overwrite crops, in either direction ----
  await page.getByTestId('preset-portfolio').click();
  expect(await allCrops(page)).toEqual(regular);
  await page.getByTestId('preset-reel').click();
  expect(await allCrops(page)).toEqual(reelCrops);
  await expect(page.getByTestId('format-jpeg')).toHaveAttribute('aria-pressed', 'true'); // JPG by default again
});

test('per-image encode failure is reported by name and left out', async ({ page }) => {
  // Make the browser's JPG encoder fail for 600 px-wide canvases only (small-card at WhatsApp size).
  await page.addInitScript(() => {
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, cb: BlobCallback, type?: string, q?: number) {
      if (type === 'image/jpeg' && this.width === 600) return cb(null);
      return toBlob.call(this, cb, type, q);
    };
  });
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles([join(S, 'small-card.png'), join(S, 'portrait-mobile.png'), join(S, 'broken.png')]);
  await page.getByTestId('preset-whatsapp').click();
  await expect(page.getByTestId('batch-failures')).toContainText('small-card.png', { timeout: 20_000 });
  await expect(page.getByTestId('batch-failures')).toContainText('could not encode');
  await expect(item(page, 'small-card.png')).toContainText('Encode failed');
  await expect(item(page, 'broken.png').getByTestId('item-error')).toContainText("Couldn't decode");
  await expect(page.getByTestId('download-zip')).toContainText('1 file');
});
