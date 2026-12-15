import { expect, test, type Page } from '@playwright/test';
import { join, resolve } from 'node:path';

// Keyboard behaviour of the Reel Cover upscale prompt, for single and ZIP downloads.
const S = resolve('samples');
const focused = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? document.activeElement?.tagName);
const insideDialog = (page: Page) =>
  page.evaluate(() => !!document.activeElement && !!document.querySelector('[data-testid=upscale-dialog]')?.contains(document.activeElement));

async function setup(page: Page) {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles([join(S, 'small-card.png'), join(S, 'transparent-ui.png'), join(S, 'portrait-mobile.png')]);
  await expect(page.locator('[data-testid=strip-item][data-status=ready]')).toHaveCount(3, { timeout: 20_000 });
  await page.getByTestId('preset-reel').click();
  await page.locator('[data-testid=strip-item][data-name="small-card.png"] .strip-select').click();
  await expect(page.getByTestId('out-size')).not.toHaveAttribute('data-bytes', '', { timeout: 30_000 });
  await expect(page.getByTestId('download-zip')).toBeEnabled({ timeout: 30_000 });
}

for (const which of ['download-one', 'download-zip'] as const) {
  test(`upscale prompt keyboard: ${which === 'download-one' ? 'single download' : 'ZIP download'}`, async ({ page }) => {
    await setup(page);
    let downloads = 0;
    page.on('download', () => downloads++);
    const dialog = page.getByTestId('upscale-dialog');
    const open = async () => {
      await page.getByTestId(which).focus();
      await page.keyboard.press('Enter');
      await expect(dialog).toBeVisible();
    };

    // Opens with focus on Cancel; Enter on it cancels and saves nothing.
    await open();
    expect(await focused(page)).toBe('upscale-cancel');
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => focused(page)).toBe(which);
    expect(downloads).toBe(0);

    // Space on Cancel: same.
    await open();
    await page.keyboard.press(' ');
    await expect(dialog).toHaveCount(0);
    expect(downloads).toBe(0);

    // Tab and Shift+Tab stay inside the dialog.
    await open();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      expect(await insideDialog(page)).toBe(true);
    }
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await insideDialog(page)).toBe(true);
    }
    // Escape cancels and returns focus.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => focused(page)).toBe(which);
    expect(downloads).toBe(0);

    // Mouse: Cancel button also returns focus to the opener.
    await page.getByTestId(which).click();
    await expect(dialog).toBeVisible();
    await page.getByTestId('upscale-cancel').click();
    await expect.poll(() => focused(page)).toBe(which);
    expect(downloads).toBe(0);

    // Approving takes a deliberate move to "Enlarge…" (Shift+Tab from Cancel, wrapping), then Enter.
    await open();
    await page.getByTestId('upscale-enlarge').focus();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
    expect(dl.suggestedFilename()).toMatch(which === 'download-one' ? /^small-card_reel_1080x1920\.jpg$/ : /^frame-prep_reel-cover_3-images_.*\.zip$/);
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => focused(page)).toBe(which);
    expect(downloads).toBe(1);
  });
}
