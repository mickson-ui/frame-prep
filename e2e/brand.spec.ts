import { expect, test } from '@playwright/test';

test('shows the mark without a visible wordmark and serves the 32-pixel favicon', async ({ page }) => {
  await page.goto('/');
  const brand = page.getByRole('heading', { name: 'Frame Prep', level: 1 });
  await expect(brand).toBeVisible();
  const mark = brand.locator('img');
  await expect(mark).toHaveAttribute('alt', 'Frame Prep');
  await expect(brand).toHaveText('');
  await expect.poll(() => mark.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
  await expect(mark).toBeVisible();
  expect(await mark.evaluate(n => n.getBoundingClientRect().width)).toBe(28);
  const favicon = page.locator('link[rel="icon"]');
  await expect(favicon).toHaveAttribute('sizes', '32x32');
  const icon = await page.request.get(new URL((await favicon.getAttribute('href'))!, page.url()).href);
  expect(icon.ok()).toBe(true);
  expect(icon.headers()['content-type']).toContain('image/png');
  const bytes = await icon.body();
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([32, 32]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => window.innerWidth));
});

test('credits the maker with a link that keeps the current batch open', async ({ page }) => {
  await page.goto('/');
  const maker = page.getByRole('link', { name: 'by miksík' });
  await expect(maker).toBeVisible();
  await expect(maker).toHaveAttribute('href', 'https://bymiksik.com');
  await expect(maker).toHaveAttribute('target', '_blank');
  await expect(maker).toHaveAttribute('rel', 'noopener noreferrer');
});
