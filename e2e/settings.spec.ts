import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';

const key = 'frame-prep.export-settings.v1';
const fixture = resolve('samples/wide-dashboard.png');

test('remembers only export settings and clears the image batch', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await expect(page.getByTestId('crop-stage')).toBeVisible();
  await page.getByTestId('preset-reel').click();
  await page.getByTestId('format-webp').click();
  await page.locator('#quality').fill('67');
  await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), key))
    .toEqual({ preset: 'reel', format: 'webp', maxWidth: 1080, quality: 0.67 });

  await page.reload();
  await expect(page.getByTestId('preset-reel')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('format-webp')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#quality')).toHaveValue('67');
  await expect(page.getByTestId('strip-item')).toHaveCount(0);
  await expect(page.getByText('Images and crops clear on reload.', { exact: false })).toBeVisible();
});

test('rejects invalid widths without changing the preview or saved export width', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('preset-whatsapp').click();
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('width-custom').click();
  const width = page.locator('#max-width');
  const error = page.locator('#width-error');
  await expect(page.getByTestId('out-dims')).toContainText('1600 ×');
  await width.fill('');
  await width.pressSequentially('8001');
  await expect(error).toContainText('Exports still use 1,600 px.');
  await width.press('Tab');
  await expect(page.getByTestId('out-dims')).toContainText('1600 ×');
  await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}').maxWidth, key))
    .toBe(1600);
  await width.fill('1200');
  await expect(page.getByTestId('out-dims')).toContainText('1600 ×');
  await width.press('Enter');
  await expect(page.getByTestId('out-dims')).toContainText('1200 ×');
  for (const bad of ['0', '15', '8001', '1200.5', '']) {
    await width.fill(bad);
    await expect(width).toHaveAttribute('aria-invalid', 'true');
    await expect(error).toContainText('Exports still use 1,200 px.');
    await expect(page.getByTestId('out-dims')).toContainText('1200 ×');
    await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}').maxWidth, key))
      .toBe(1200);
  }
  await width.press('Escape');
  await expect(width).toHaveValue('1200');
  await expect(error).toHaveCount(0);
  await width.fill('1000');
  await width.press('Tab');
  await expect(page.getByTestId('out-dims')).toContainText('1000 ×');
  await width.fill('0');
  await page.reload();
  await expect(page.getByTestId('preset-whatsapp')).toHaveAttribute('aria-pressed', 'true');
  await expect(width).toHaveValue('1000');
  await expect(page.getByTestId('strip-item')).toHaveCount(0);
});

test('unavailable browser storage does not prevent changing settings', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => { throw new Error('test: storage unavailable'); },
    });
  });
  await page.goto('/');
  await expect(page.getByTestId('preset-portfolio')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('width-custom').click();
  await page.locator('#max-width').fill('1000');
  await expect(page.locator('#max-width')).toHaveValue('1000');
  await page.getByTestId('preset-reel').click();
  await expect(page.getByTestId('locked-size')).toContainText('1,080 × 1,920');
});

test('distinguishes a crop at the target width from a narrower crop', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('preset-whatsapp').click();
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.locator('label:has(input[name=aspect][value="1:1"])').click();
  const crop = (await page.getByTestId('crop-stage').getAttribute('data-crop'))!.split(',').map(Number);
  await page.getByTestId('width-custom').click();
  const width = page.locator('#max-width');
  await width.fill(String(crop[2]));
  await width.press('Enter');
  await expect(page.getByTestId('native-width-note')).toHaveText('Already at the target width.');
  await width.fill(String(crop[2] + 1));
  await width.press('Tab');
  await expect(page.getByTestId('native-width-note')).toContainText('Crop is narrower than max width');
  await width.fill(String(crop[2] - 1));
  await width.press('Enter');
  await expect(page.getByTestId('native-width-note')).toHaveCount(0);
});

test('quick widths apply without typing and persist per browser', async ({ page }) => {
  await page.goto('/');
  const custom = page.getByTestId('width-custom');
  const field = page.locator('#max-width');
  await expect(page.getByTestId('width-1920')).toHaveAttribute('aria-pressed', 'true');
  await expect(field).toBeHidden();
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByRole('button', { name: 'Small 800 px' }).click();
  await expect(page.getByTestId('out-dims')).toHaveText('800 × 350');
  await expect(page.getByTestId('width-800')).toHaveAttribute('aria-pressed', 'true');
  await expect(field).toBeHidden();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
  expect(download.suggestedFilename()).toBe('wide-dashboard_original_800x350.webp');
  await page.reload();
  await expect(page.getByTestId('width-800')).toHaveAttribute('aria-pressed', 'true');
  await custom.click();
  await expect(field).toBeVisible();
  await expect(field).toHaveValue('800');
  await page.getByTestId('width-1200').click();
  await expect(field).toBeHidden();
  await expect(page.getByTestId('width-1200')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('preset-whatsapp').click();
  await expect(page.getByTestId('width-1600')).toHaveAttribute('aria-pressed', 'true');
});
