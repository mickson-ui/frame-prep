import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Stage 1: WhatsApp (JPG) and Portfolio (WebP) presets through the one export pipeline.
const S = resolve('samples');
const FILES = [
  'rotated-exif6.jpg', // stored sideways, EXIF Orientation=6, carries GPS + camera tags
  'transparent-ui.png',
  'dup-a/screen.png',
  'dup-b/screen.png',
  'small-card.png',
  'photo-wide.jpg',
  'wide-dashboard.png',
].map((f) => join(S, f));

const item = (page: Page, name: string, nth = 0) => page.locator(`[data-testid=strip-item][data-name="${name}"]`).nth(nth);
const cropOf = async (page: Page) => (await page.getByTestId('crop-stage').getAttribute('data-crop'))!.split(',').map(Number);
async function select(page: Page, name: string, nth = 0) {
  await item(page, name, nth).locator('.strip-select').click();
  await expect(item(page, name, nth)).toHaveClass(/is-active/);
}
const aspect = (page: Page, a: string) => page.locator('.segmented label', { hasText: a }).click();
const allCrops = (page: Page) =>
  page.locator('[data-testid=strip-item][data-status=ready]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.crop));

function forceSafariLikeCanvas(page: Page) {
  return page.addInitScript(() => {
    const P = HTMLCanvasElement.prototype;
    const toBlob = P.toBlob;
    P.toBlob = function (this: HTMLCanvasElement, cb: BlobCallback, type?: string, q?: number) {
      return toBlob.call(this, cb, type === 'image/webp' ? 'image/png' : type, q);
    };
    const toDataURL = P.toDataURL;
    P.toDataURL = function (this: HTMLCanvasElement, type?: string, q?: number) {
      return toDataURL.call(this, type === 'image/webp' ? 'image/png' : type, q);
    };
  });
}

async function exportBatch(page: Page, dir: string, ext: 'jpg' | 'webp', encoder: string, singleOf: string) {
  mkdirSync(join(dir, 'single'), { recursive: true });
  const manifest: Record<string, unknown>[] = [];
  const ready = page.locator('[data-testid=strip-item][data-status=ready]');
  const n = await ready.count();
  for (let i = 0; i < n; i++) {
    await ready.nth(i).locator('.strip-select').click();
    await expect(page.getByTestId('out-name')).toHaveText(new RegExp(`\\.${ext}$`));
    await expect(page.getByTestId('out-size')).not.toHaveAttribute('data-bytes', '', { timeout: 30_000 });
    await expect(page.getByTestId('out-encoder')).toHaveAttribute('data-encoder', encoder);
    manifest.push({
      source: await ready.nth(i).getAttribute('data-name'),
      sourceIndex: i,
      crop: await cropOf(page),
      out: (await page.getByTestId('out-dims').innerText()).split('×').map((s) => Number(s.trim())),
      bytes: Number(await page.getByTestId('out-size').getAttribute('data-bytes')),
      filename: await page.getByTestId('out-name').innerText(),
      encoder,
    });
  }
  await select(page, singleOf);
  await expect(page.getByTestId('out-size')).not.toHaveAttribute('data-bytes', '');
  const [single] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
  await single.saveAs(join(dir, 'single', single.suggestedFilename()));
  const zipBtn = page.getByTestId('download-zip');
  await expect(zipBtn).toBeEnabled({ timeout: 60_000 });
  const [zip] = await Promise.all([page.waitForEvent('download'), zipBtn.click()]);
  await zip.saveAs(join(dir, zip.suggestedFilename()));
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({ samples: S, single: single.suggestedFilename(), zip: zip.suggestedFilename(), encoder, items: manifest }, null, 2),
  );
  return { single: single.suggestedFilename(), zip: zip.suggestedFilename(), names: manifest.map((m) => m.filename as string) };
}

for (const mode of ['native', 'safari-like'] as const) {
  test(`presets: Portfolio WebP and WhatsApp JPG keep crops, real bytes · ${mode}`, async ({ page }, info) => {
    const base = resolve('test-output', info.project.name);
    if (mode === 'safari-like') await forceSafariLikeCanvas(page);
    const webpEncoder = mode === 'native' ? 'native' : 'wasm';

    await page.goto('/');
    await page.getByTestId('file-input').setInputFiles(FILES);
    await expect(page.locator('[data-testid=strip-item][data-status=ready]')).toHaveCount(7, { timeout: 20_000 });
    // EXIF orientation is applied on decode: the sideways-stored JPG is upright 1170 × 2532.
    await expect(item(page, 'rotated-exif6.jpg')).toContainText('1170 × 2532');

    // Default preset: Portfolio, WebP, 1,920 px, quality 82.
    await expect(page.getByTestId('preset-portfolio')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('preset-whatsapp')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('width-1920')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#quality')).toHaveValue('82');
    await expect(page.getByTestId('download-one')).toHaveText('Download WebP');

    // Crops, made with the existing controls.
    await select(page, 'rotated-exif6.jpg');
    await aspect(page, '16:9');
    await page.locator('#pos-y').focus();
    await page.keyboard.press('Home'); // top of the upright image
    await select(page, 'transparent-ui.png');
    await aspect(page, '4:3');
    await select(page, 'screen.png', 0);
    await aspect(page, '9:16');
    await select(page, 'screen.png', 1);
    await aspect(page, '9:16');
    await select(page, 'wide-dashboard.png');
    await aspect(page, '1:1');
    await page.locator('#pos-x').focus();
    await page.keyboard.press('End');
    const crops = await allCrops(page);
    expect(crops).toHaveLength(7);

    const pf = await exportBatch(page, base + (mode === 'native' ? '-portfolio' : '-portfolio-fallback'), 'webp', webpEncoder, 'rotated-exif6.jpg');
    expect(pf.single).toBe('rotated-exif6_16x9_1170x658.webp');
    expect(pf.zip).toMatch(/^frame-prep_portfolio_7-images_\d{4}-\d\d-\d\d\.zip$/);
    expect(pf.names).toContain('screen_9x16_563x1000.webp');
    expect(pf.names).toContain('screen-2_9x16_563x1000.webp');

    // One click: WhatsApp. Format, size and quality change; crops do not.
    await page.getByTestId('preset-whatsapp').click();
    await expect(page.getByTestId('preset-whatsapp')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('width-1600')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#quality')).toHaveValue('82');
    await expect(page.getByTestId('download-one')).toHaveText('Download JPG');
    expect(await allCrops(page)).toEqual(crops);

    const wa = await exportBatch(page, base + (mode === 'native' ? '-whatsapp' : '-whatsapp-safarilike'), 'jpg', 'native', 'transparent-ui.png');
    expect(wa.single).toBe('transparent-ui_4x3_1200x900.jpg');
    expect(wa.zip).toMatch(/^frame-prep_whatsapp_7-images_\d{4}-\d\d-\d\d\.zip$/);
    expect(wa.names).toContain('wide-dashboard_1x1_1400x1400.jpg');
    expect(wa.names).toContain('screen-2_9x16_563x1000.jpg');
    expect(new Set(wa.names.map((x) => x.toLowerCase())).size).toBe(7);

    // Quality and max width are adjustable below the preset, and resettable.
    await select(page, 'photo-wide.jpg');
    await expect(page.getByTestId('out-dims')).toHaveText('1600 × 700');
    await page.getByTestId('width-custom').click();
    await page.locator('#max-width').fill('1000');
    await page.locator('#max-width').press('Enter');
    await expect(page.getByTestId('out-dims')).toHaveText('1000 × 438');
    await page.locator('#quality').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#quality')).toHaveValue('81');
    await expect(page.getByTestId('preset-note')).toContainText('WhatsApp preset, adjusted below');
    await page.getByRole('button', { name: 'Reset to WhatsApp' }).click();
    await expect(page.getByTestId('width-1600')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#quality')).toHaveValue('82');
    await expect(page.getByTestId('out-dims')).toHaveText('1600 × 700');

    // Back to Portfolio: still the same crops.
    await page.getByTestId('preset-portfolio').click();
    await expect(page.getByTestId('width-1920')).toHaveAttribute('aria-pressed', 'true');
    expect(await allCrops(page)).toEqual(crops);
    await page.screenshot({ path: join(base + '-whatsapp', '..', `${info.project.name}-presets-${mode}.png`) });
  });
}
