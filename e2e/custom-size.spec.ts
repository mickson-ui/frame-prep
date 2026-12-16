import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('Custom size crops without stretching and downloads transparent PNG and a matching ZIP', async ({ page }) => {
  await page.goto('/');
  const source = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 600;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#00a368';
    ctx.fillRect(400, 200, 200, 200);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const image = (name: string) => ({ name, mimeType: 'image/png', buffer: Buffer.from(source, 'base64') });
  await page.getByTestId('file-input').setInputFiles([image('sample.png'), image('another.png')]);
  const crop = page.getByTestId('crop-stage');
  await page.getByRole('radio', { name: '16:9' }).check();
  const original = await crop.getAttribute('data-crop');

  await page.getByTestId('preset-custom').click();
  await expect(page.getByTestId('format-png')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#quality')).toHaveCount(0);
  const width = page.getByLabel('Width (px)', { exact: true });
  const height = page.getByLabel('Height (px)', { exact: true });
  await width.fill('8000');
  await height.fill('8000');
  await expect(page.getByRole('button', { name: 'Apply size' })).toBeDisabled();
  await expect(page.getByTestId('download-one')).toBeDisabled();
  await expect(page.getByText('Use whole numbers', { exact: false })).toBeVisible();
  await width.fill('300');
  await height.fill('300');
  await page.getByRole('button', { name: 'Apply size' }).click();
  await expect(crop).toHaveAttribute('data-crop', '200,0,600,600');
  await expect(page.getByTestId('out-dims')).toHaveText('300 × 300');
  await page.getByRole('button', { name: 'Phone preview' }).click();
  const btn = page.getByTestId('download-one');
  await expect(btn).toHaveText('Download PNG');
  const [single] = await Promise.all([page.waitForEvent('download'), btn.click()]);
  expect(single.suggestedFilename()).toBe('sample_custom_300x300.png');
  const png = await readFile((await single.path())!);
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(png.readUInt32BE(16)).toBe(300);
  expect(png.readUInt32BE(20)).toBe(300);
  const pixels = await page.evaluate(async (data) => {
    const im = new Image();
    im.src = 'data:image/png;base64,' + data;
    await im.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 300;
    const c = canvas.getContext('2d')!;
    c.drawImage(im, 0, 0);
    return [[5, 5], [110, 110], [190, 190], [205, 150]].map(([x, y]) => Array.from(c.getImageData(x, y, 1, 1).data));
  }, png.toString('base64'));
  expect(pixels).toEqual([[0, 0, 0, 0], [0, 163, 104, 255], [0, 163, 104, 255], [0, 0, 0, 0]]);
  const [archive] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-zip').click()]);
  const zip = await readFile((await archive.path())!);
  const entries = new Map<string, Buffer>();
  for (let offset = 0; zip.readUInt32LE(offset) === 0x04034b50;) {
    const size = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const start = offset + 30 + nameLength + zip.readUInt16LE(offset + 28);
    entries.set(zip.toString('utf8', offset + 30, offset + 30 + nameLength), zip.subarray(start, start + size));
    offset = start + size;
  }
  expect([...entries.keys()]).toEqual(['sample_custom_300x300.png', 'another_custom_300x300.png']);
  expect(entries.get(single.suggestedFilename())?.equals(png)).toBe(true);
  await page.reload();
  await expect(width).toHaveValue('300');
  await expect(height).toHaveValue('300');
  await expect(page.getByTestId('strip-item')).toHaveCount(0);
  await page.getByTestId('file-input').setInputFiles([image('sample.png')]);
  await page.getByTestId('preset-portfolio').click();
  await expect(crop).not.toHaveAttribute('data-crop', original!); // The earlier crop correctly cleared on reload.
});

test('Switching size modes preserves the regular crop and enlargement needs fresh consent', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles('samples/small-card.png');
  await page.getByRole('radio', { name: '16:9' }).check();
  const crop = page.getByTestId('crop-stage');
  const regular = (await crop.getAttribute('data-crop'))!;
  await page.getByTestId('preset-custom').click();
  const download = page.getByTestId('download-one');
  await download.click();
  await expect(page.getByTestId('upscale-dialog')).toBeVisible();
  await expect(page.getByTestId('upscale-cancel')).toBeFocused();
  await page.getByTestId('upscale-cancel').click();
  await page.getByTestId('allow-upscale').check();
  await page.getByLabel('Width (px)', { exact: true }).fill('1000');
  await page.getByRole('button', { name: 'Apply size' }).click();
  await expect(page.getByTestId('allow-upscale')).not.toBeChecked();
  const dims = page.getByTestId('out-dims');
  await expect(dims).toHaveText('1000 × 800');
  await page.getByTestId('preset-portfolio').click();
  await expect(crop).toHaveAttribute('data-crop', regular);
  await page.getByTestId('format-png').click();
  await expect(crop).toHaveAttribute('data-crop', regular);
  await expect(page.getByTestId('download-one')).toHaveText('Download PNG');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
  await page.getByTestId('preset-reel').click();
  await expect(page.getByTestId('locked-size')).toContainText('1,080 × 1,920');
  await expect(page.getByTestId('format-png')).toHaveCount(0);
});
