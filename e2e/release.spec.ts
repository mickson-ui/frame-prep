import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Release QA batch: 12 files (10 valid + corrupt PNG + text file) through every preset.
// Downloads land in test-output/release-<project>-<preset>/ for scripts/verify_exports.py.
const S = resolve('samples');
const NAMES = [
  'portrait-mobile.png',
  'wide-dashboard.png',
  'transparent-ui.png',
  'dup-a/screen.png',
  'dup-b/screen.png',
  'small-card.png',
  'photo-wide.jpg',
  'already.webp',
  'rotated-exif6.jpg', // EXIF Orientation=6 + GPS
  'small-800.jpg', // needs enlarging for Reel Cover
  'broken.png', // corrupt
  'notes.txt', // not an image
];
const FILES = NAMES.map((f) => join(S, f));
const VALID = 10;
const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');

const item = (page: Page, name: string, nth = 0) => page.locator(`[data-testid=strip-item][data-name="${name}"]`).nth(nth);
async function select(page: Page, name: string, nth = 0) {
  await item(page, name, nth).locator('.strip-select').click();
  await expect(item(page, name, nth)).toHaveClass(/is-active/);
}
const aspect = (page: Page, a: string) => page.locator('.segmented label', { hasText: a }).click();

async function exportPreset(page: Page, dir: string, ext: string, singleOf: string, encoder: string, expectConsent = false) {
  mkdirSync(join(dir, 'single'), { recursive: true });
  const ready = page.locator('[data-testid=strip-item][data-status=ready]');
  await expect(page.getByTestId('download-zip')).toBeEnabled({ timeout: 90_000 });
  const items: Record<string, unknown>[] = [];
  for (let i = 0; i < VALID; i++) {
    await ready.nth(i).locator('.strip-select').click();
    await expect(page.getByTestId('out-name')).toHaveText(new RegExp(`\\.${ext}$`));
    await expect(page.getByTestId('out-size')).not.toHaveAttribute('data-bytes', '');
    items.push({
      source: await ready.nth(i).getAttribute('data-name'),
      sourceIndex: i,
      crop: (await page.getByTestId('crop-stage').getAttribute('data-crop'))!.split(',').map(Number),
      out: (await page.getByTestId('out-dims').innerText()).split('×').map((s) => Number(s.trim())),
      bytes: Number(await page.getByTestId('out-size').getAttribute('data-bytes')),
      filename: await page.getByTestId('out-name').innerText(),
      encoder,
      upscale: (await page.getByTestId('upscale-warning').count()) > 0,
    });
  }
  const batchOriginal = Number(await page.getByTestId('batch-original').getAttribute('data-bytes'));
  const batchExport = Number(await page.getByTestId('batch-export').getAttribute('data-bytes'));

  await select(page, singleOf);
  await expect(page.getByTestId('out-size')).not.toHaveAttribute('data-bytes', '');
  const needsConsent = (await page.getByTestId('upscale-warning').count()) > 0;
  let single;
  if (needsConsent) {
    await page.getByTestId('download-one').click();
    await expect(page.getByTestId('upscale-dialog')).toBeVisible();
    [single] = await Promise.all([page.waitForEvent('download'), page.getByTestId('upscale-enlarge').click()]);
  } else {
    [single] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
    await expect(page.getByTestId('upscale-dialog')).toHaveCount(0);
  }
  await single.saveAs(join(dir, 'single', single.suggestedFilename()));

  let zip;
  if (expectConsent) {
    await page.getByTestId('download-zip').click();
    await expect(page.getByTestId('upscale-dialog')).toBeVisible();
    [zip] = await Promise.all([page.waitForEvent('download'), page.getByTestId('upscale-enlarge').click()]);
  } else {
    [zip] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-zip').click()]);
    await expect(page.getByTestId('upscale-dialog')).toHaveCount(0);
  }
  await zip.saveAs(join(dir, zip.suggestedFilename()));
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({ samples: S, single: single.suggestedFilename(), zip: zip.suggestedFilename(), encoder, batchOriginal, batchExport, items }, null, 2),
  );
  return { items, zip: zip.suggestedFilename(), batchOriginal, batchExport };
}

test('release batch: 12 mixed files through WhatsApp, Portfolio and Reel Cover', async ({ page }, info) => {
  test.setTimeout(240_000);
  const before = Object.fromEntries(FILES.map((f) => [f, sha(f)]));
  const base = resolve('test-output', `release-${info.project.name}`);

  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(FILES);
  await expect(page.locator('[data-testid=strip-item][data-status=loading]')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('[data-testid=strip-item][data-status=ready]')).toHaveCount(VALID);
  // Bad files are reported individually and don't block the rest.
  await expect(item(page, 'broken.png').getByTestId('item-error')).toContainText("Couldn't decode");
  await expect(item(page, 'notes.txt').getByTestId('item-error')).toContainText('Not a PNG, JPG or WebP');
  await expect(item(page, 'rotated-exif6.jpg')).toContainText('1170 × 2532');

  // Regular crops.
  await select(page, 'rotated-exif6.jpg');
  await aspect(page, '16:9');
  await page.locator('#pos-y').focus();
  await page.keyboard.press('Home');
  await select(page, 'transparent-ui.png');
  await aspect(page, '4:3');
  await page.getByTestId('crop-stage').focus();
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await select(page, 'screen.png', 0);
  await aspect(page, '9:16');
  await select(page, 'screen.png', 1);
  await aspect(page, '9:16');
  await select(page, 'wide-dashboard.png');
  await aspect(page, '1:1');
  await page.locator('#pos-x').focus();
  await page.keyboard.press('End');

  // WhatsApp JPG.
  await page.getByTestId('preset-whatsapp').click();
  const wa = await exportPreset(page, base + '-whatsapp', 'jpg', 'transparent-ui.png', 'native');
  expect(wa.zip).toMatch(/^frame-prep_whatsapp_10-images_/);

  // Portfolio WebP.
  await page.getByTestId('preset-portfolio').click();
  const pf = await exportPreset(page, base + '-portfolio', 'webp', 'rotated-exif6.jpg', 'native');
  expect(pf.zip).toMatch(/^frame-prep_portfolio_10-images_/);

  // Reel Cover JPG: own crops; move the focal point on two images.
  await page.getByTestId('preset-reel').click();
  await select(page, 'portrait-mobile.png');
  await page.locator('#pos-y').focus();
  await page.keyboard.press('Home');
  await select(page, 'wide-dashboard.png');
  await page.locator('#pos-x').focus();
  await page.keyboard.press('End');
  await select(page, 'small-800.jpg');
  await expect(page.getByTestId('upscale-warning')).toContainText('enlarged 3.20×');
  const reel = await exportPreset(page, base + '-reel', 'jpg', 'small-800.jpg', 'native', true);
  expect(reel.zip).toMatch(/^frame-prep_reel-cover_10-images_/);
  expect(reel.items.every((m) => (m.out as number[]).join('x') === '1080x1920')).toBe(true);
  expect(reel.items.filter((m) => m.upscale).map((m) => m.source).sort()).toEqual(
    ['already.webp', 'photo-wide.jpg', 'screen.png', 'screen.png', 'small-800.jpg', 'small-card.png', 'transparent-ui.png', 'wide-dashboard.png'].sort(),
  );

  // Reel Cover WebP option.
  await page.getByTestId('format-webp').click();
  await exportPreset(page, base + '-reel-webp', 'webp', 'portrait-mobile.png', 'native');

  // Honest totals: originals = sum of the 10 valid source files.
  const validSizes = FILES.filter((f) => !/broken|notes/.test(f)).reduce((a, f) => a + statSync(f).size, 0);
  for (const r of [wa, pf, reel]) {
    expect(r.batchOriginal).toBe(validSizes);
    expect(r.batchExport).toBe(r.items.reduce((a, m) => a + (m.bytes as number), 0));
  }

  // Originals unchanged.
  for (const f of FILES) expect(sha(f), f).toBe(before[f]);
});
