import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';

test('Reel Cover uses the selected format label before the new encode completes', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(resolve('samples/portrait-mobile.png'));
  await page.getByTestId('preset-reel').click();
  const download = page.getByTestId('download-one');
  await expect(download).toHaveText('Download JPG');
  await expect(download).toBeEnabled();

  // Install a gate after the initial JPG has completed so the test cannot pass
  // merely because encoding finishes before Playwright checks the label.
  await page.evaluate(() => {
    const nativeToBlob = HTMLCanvasElement.prototype.toBlob;
    const pending = new Map<string, () => void>();
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      if (this.width === 1080 && this.height === 1920 && type) {
        pending.set(type, () => nativeToBlob.call(this, callback, type, quality));
        document.documentElement.dataset.pendingEncode = type;
        return;
      }
      nativeToBlob.call(this, callback, type, quality);
    };
    document.addEventListener('release-reel-encode', () => {
      const type = document.documentElement.dataset.pendingEncode;
      if (!type) return;
      pending.get(type)?.();
      pending.delete(type);
      delete document.documentElement.dataset.pendingEncode;
    });
  });
  for (const [id, label, mime, extension] of [
    ['webp', 'WebP', 'image/webp', 'webp'],
    ['jpeg', 'JPG', 'image/jpeg', 'jpg'],
  ]) {
    await page.getByTestId(`format-${id}`).click();
    await expect(download).toHaveText(`Download ${label}`);
    await expect(download).toBeDisabled();
    await expect(page.locator('html')).toHaveAttribute('data-pending-encode', mime);
    await expect(page.getByTestId('out-size')).toHaveText('Encoding…');
    await page.evaluate(() => document.dispatchEvent(new Event('release-reel-encode')));
    await expect(download).toBeEnabled();
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
    expect(file.suggestedFilename()).toBe(`portrait-mobile_reel_1080x1920.${extension}`);
  }
});
