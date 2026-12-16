import { expect, test, type Download, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const tiny = {
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64'),
};

async function bytes(download: Download) {
  return readFile((await download.path())!);
}

function entries(archive: Buffer) {
  const result = new Map<string, Buffer>();
  let i = 0;
  while (archive.readUInt32LE(i) === 0x04034b50) {
    expect(archive.readUInt16LE(i + 8)).toBe(0);
    const length = archive.readUInt32LE(i + 18);
    const endName = i + 30 + archive.readUInt16LE(i + 26);
    const start = endName + archive.readUInt16LE(i + 28);
    result.set(archive.toString('utf8', i + 30, endName), archive.subarray(start, start + length));
    i = start + length;
  }
  expect(archive.readUInt32LE(i)).toBe(0x02014b50);
  return result;
}

async function downloadZip(page: Page) {
  const button = page.getByTestId('download-zip');
  await expect(button).toBeEnabled({ timeout: 30_000 });
  const expectedSize = Number(await button.getAttribute('data-zip-bytes'));
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const raw = await bytes(download);
  expect(raw.length).toBe(expectedSize);
  return entries(raw);
}

test('skipping is opt-in and keeps the remaining ZIP entries byte-for-byte identical', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('preset-whatsapp').click();
  const wide = await readFile(resolve('samples/wide-dashboard.png'));
  const padded = Buffer.concat([wide, Buffer.alloc(512_000)]);
  await page.getByTestId('file-input').setInputFiles([
    { name: 'wide.png', mimeType: 'image/png', buffer: padded },
    { name: 'tiny.png', ...tiny },
    { name: 'tiny.png', ...tiny },
  ]);
  const toggle = page.getByRole('checkbox', { name: 'Skip larger exports in ZIP' });
  await expect(toggle).not.toBeChecked();
  const all = await downloadZip(page);
  expect([...all.keys()]).toEqual(['wide_original_1600x700.jpg', 'tiny_original_1x1.jpg', 'tiny-2_original_1x1.jpg']);
  expect([...all.values()].every((data) => data[0] === 255 && data[1] === 216)).toBe(true);
  await expect(page.getByTestId('batch-bigger')).toContainText('2 files got bigger');
  await toggle.check();
  await expect(page.getByTestId('batch-skipped')).toContainText('tiny_original_1x1.jpg');
  await expect(page.getByTestId('batch-skipped')).toContainText('tiny-2_original_1x1.jpg');
  await expect(page.getByTestId('download-zip')).toContainText('1 file');
  const filtered = await downloadZip(page);
  expect([...filtered.entries()]).toEqual([[...all.entries()][0]]);
  expect(Number(await page.getByTestId('batch-export').getAttribute('data-bytes'))).toBe([...filtered.values()][0].length);
  expect(Number(await page.getByTestId('batch-original').getAttribute('data-bytes'))).toBe(padded.length);
  await toggle.uncheck();
  expect([...await downloadZip(page)]).toEqual([...all]);
});

test('all excluded disables the ZIP but not a single-file download', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('preset-whatsapp').click();
  await page.getByTestId('file-input').setInputFiles({ name: 'tiny.png', ...tiny });
  const single = page.getByTestId('download-one');
  await expect(single).toBeEnabled();
  await page.getByTestId('skip-larger').check();
  await expect(page.getByTestId('download-zip')).toBeDisabled();
  await expect(page.getByTestId('batch-skipped')).toContainText('Turn off');
  const [download] = await Promise.all([page.waitForEvent('download'), single.click()]);
  expect(download.suggestedFilename()).toBe('tiny_original_1x1.jpg');
  expect((await bytes(download)).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  await page.reload();
  await expect(page.getByTestId('skip-larger')).not.toBeChecked();
});

test('Reel consent only lists images that will actually be in the ZIP', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('preset-reel').click();
  const portrait = await readFile(resolve('samples/small-card.png'));
  await page.getByTestId('file-input').setInputFiles([
    { name: 'reel.png', mimeType: 'image/png', buffer: Buffer.concat([portrait, Buffer.alloc(1_000_000)]) },
    { name: 'tiny.png', ...tiny },
  ]);
  await page.getByTestId('skip-larger').check();
  const zip = page.getByTestId('download-zip');
  await expect(zip).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('batch-skipped')).toContainText('tiny_reel_1080x1920.jpg');
  await zip.click();
  const dialog = page.getByTestId('upscale-dialog');
  await expect(dialog).toContainText('reel.png');
  await expect(dialog).not.toContainText('tiny.png');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('upscale-enlarge').click()]);
  expect([...entries(await bytes(download)).keys()]).toEqual(['reel_reel_1080x1920.jpg']);
});

test('Custom PNG ZIP filters before enlargement consent, with single export and unapplied size protection', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('preset-custom').click();
  const b64 = await page.evaluate(() => [600, 1600].map((w) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = w * 0.6;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#008800';
    c.fillRect(w * 0.25, 100, w * 0.5, 100);
    return canvas.toDataURL('image/png').split(',')[1];
  }));
  const files = [tiny.buffer, ...b64.map((s) => Buffer.concat([Buffer.from(s, 'base64'), Buffer.alloc(512_000)]))];
  await page.getByTestId('file-input').setInputFiles(['skip.png', 'enlarge.png', 'keep.png'].map((name, i) => ({
    name, mimeType: 'image/png', buffer: files[i],
  })));
  const zip = page.getByTestId('download-zip');
  const one = page.getByTestId('download-one');
  const prompt = page.getByTestId('upscale-dialog');
  await expect(zip).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('batch-bigger')).toContainText('1 file got bigger');
  await page.getByTestId('skip-larger').check();
  await expect(page.getByTestId('batch-skipped')).toContainText('skip_custom_1200x800.png');
  await expect(page.getByTestId('batch-consent')).toContainText('1 image would be enlarged');
  let downloads = 0;
  page.on('download', () => downloads++);
  await zip.click();
  await expect(prompt).toContainText('enlarge.png');
  await expect(prompt).not.toContainText('skip.png');
  await page.getByTestId('upscale-cancel').click();
  expect(downloads).toBe(0);
  await page.getByLabel('Height (px)', { exact: true }).fill('630');
  await expect(zip).toBeDisabled();
  await expect(one).toBeDisabled();
  await page.getByRole('button', { name: 'Apply size' }).click();
  await expect(zip).toBeEnabled({ timeout: 30_000 });
  await zip.click();
  const [trimmed] = await Promise.all([page.waitForEvent('download'), page.getByTestId('upscale-skip').click()]);
  expect([...entries(await bytes(trimmed)).keys()]).toEqual(['keep_custom_1200x630.png']);
  await zip.click();
  const size = Number(await zip.getAttribute('data-zip-bytes'));
  const [approved] = await Promise.all([page.waitForEvent('download'), page.getByTestId('upscale-enlarge').click()]);
  const raw = await bytes(approved);
  expect(raw.length).toBe(size);
  const included = entries(raw);
  expect([...included.keys()]).toEqual(['enlarge_custom_1200x630.png', 'keep_custom_1200x630.png']);
  const png = included.get('enlarge_custom_1200x630.png')!;
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(await page.evaluate(async (data) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(8, 8, 1, 1).data[3];
  }, png.toString('base64'))).toBe(0);
  await page.locator('[data-testid=strip-item][data-name="enlarge.png"] .strip-select').click();
  const [same] = await Promise.all([page.waitForEvent('download'), one.click()]);
  expect((await bytes(same)).equals(png)).toBe(true);
  await page.locator('[data-testid=strip-item][data-name="skip.png"] .strip-select').click();
  await one.click();
  await expect(prompt).toContainText('skip.png');
  const [excluded] = await Promise.all([page.waitForEvent('download'), page.getByTestId('upscale-enlarge').click()]);
  expect(excluded.suggestedFilename()).toBe('skip_custom_1200x630.png');
});
