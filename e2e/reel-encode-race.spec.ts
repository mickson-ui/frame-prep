import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

for (const outcome of ['success', 'failure'] as const) {
  test(`late JPG ${outcome} cannot displace the newer Reel Cover WebP`, async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('preset-reel').click();
    await page.evaluate((result) => {
      const nativeToBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
        if (type !== 'image/jpeg' || this.width !== 1080 || this.height !== 1920) {
          nativeToBlob.call(this, callback, type, quality);
          return;
        }
        nativeToBlob.call(this, (blob) => {
          document.addEventListener('finish-old-reel-encode', () => {
            callback(result === 'success' ? blob : null);
          }, { once: true });
          document.documentElement.dataset.heldJpg = 'true';
        }, type, quality);
      };
    }, outcome);
    await page.getByTestId('file-input').setInputFiles(resolve('samples/portrait-mobile.png'));
    await expect(page.locator('html')).toHaveAttribute('data-held-jpg', 'true');
    await page.getByTestId('format-webp').click();

    const download = page.getByTestId('download-one');
    await expect(download).toHaveText('Download WebP');
    await expect(download).toBeEnabled();

    // Deliver the older result, then let its promise continuation and UI updates run.
    await page.evaluate(() => {
      document.dispatchEvent(new Event('finish-old-reel-encode'));
      return new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    });
    await expect(download).toBeEnabled({ timeout: 2_000 });
    await expect(page.getByTestId('encode-error')).toHaveCount(0);
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
    expect(file.suggestedFilename()).toBe('portrait-mobile_reel_1080x1920.webp');
    const bytes = await readFile((await file.path())!);
    expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
    expect(bytes.toString('ascii', 8, 12)).toBe('WEBP');
  });
}
