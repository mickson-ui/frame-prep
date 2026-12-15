import { expect, test, type Download, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

// Run on the real file with: BOOKSTORE_IMAGE=/path/to/Bookstore\ Reviews.png npx playwright test display-width
const IMAGE = process.env.BOOKSTORE_IMAGE ?? resolve('samples/bookstore-reviews-standin.png');
const OTHER = resolve('samples/wide-dashboard.png');

const sha = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');
const fmt = (n: number) => `${n.toLocaleString('en-US')} px`;

async function save(d: Download, dir: string) {
  const p = join(dir, d.suggestedFilename());
  await d.saveAs(p);
  return p;
}
function zipEntries(path: string): Record<string, string> {
  const py = `import zipfile,hashlib,json,sys
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
print(json.dumps({n: hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()}))`;
  return JSON.parse(execFileSync('python3', ['-c', py, path]).toString());
}

async function snapshotExport(page: Page, dir: string) {
  await page.getByRole('button', { name: 'Crop', exact: true }).click();
  await expect(page.getByTestId('out-size')).not.toHaveAttribute('data-bytes', '', { timeout: 20_000 });
  const state = {
    crop: await page.getByTestId('crop-stage').getAttribute('data-crop'),
    dims: await page.getByTestId('out-dims').innerText(),
    bytes: await page.getByTestId('out-size').getAttribute('data-bytes'),
    name: await page.getByTestId('out-name').innerText(),
  };
  mkdirSync(dir, { recursive: true });
  const [one] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
  const onePath = await save(one, dir);
  await expect(page.getByTestId('download-zip')).toBeEnabled({ timeout: 20_000 });
  const [zip] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-zip').click()]);
  const zipPath = await save(zip, dir);
  return { state, file: { name: basename(onePath), sha: sha(readFileSync(onePath)) }, zip: zipEntries(zipPath) };
}

async function setDesktopWidth(page: Page, w: number) {
  await page.getByRole('button', { name: 'Desktop preview' }).click();
  await page.getByTestId('display-width-input').fill(String(w));
  await page.getByTestId('display-width-input').press('Enter');
  await expect(page.getByTestId('preview-figure')).toHaveJSProperty('offsetWidth', w);
  await expect(page.getByTestId('preview-img')).toBeVisible();
}

test('display width is preview-only: Bookstore Reviews at 350 and 1,200 px on desktop', async ({ page }, info) => {
  const out = resolve('test-output', info.project.name, 'display-width');
  const label = basename(IMAGE);
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles([IMAGE, OTHER]);
  await expect(page.locator('[data-testid=strip-item][data-status=ready]')).toHaveCount(2, { timeout: 20_000 });
  await page.locator(`[data-testid=strip-item][data-name="${label}"] .strip-select`).click();

  const baseline = await snapshotExport(page, join(out, '0-baseline'));
  const exportW = Number(baseline.state.dims.split('×')[0].trim());
  if (!process.env.BOOKSTORE_IMAGE) expect(baseline.state.dims).toBe('375 × 812');

  // Defaults: Desktop 1,200, Phone 350.
  await page.getByRole('button', { name: 'Desktop preview' }).click();
  await expect(page.getByTestId('display-width-input')).toHaveValue('1200');
  await page.getByRole('button', { name: 'Phone preview' }).click();
  await expect(page.getByTestId('display-width-input')).toHaveValue('350');

  // Desktop at 350 px.
  await setDesktopWidth(page, 350);
  await expect(page.getByTestId('sharpness')).toHaveText(
    exportW < 350
      ? `${fmt(exportW)} image shown at 350 px. This image will look soft at this size.`
      : `${fmt(exportW)} image shown at 350 px. Sharp at 1×${exportW >= 700 ? ' and 2×.' : ', below 2×.'}`,
  );
  if (!process.env.BOOKSTORE_IMAGE)
    await expect(page.getByTestId('sharpness')).toHaveText('375 px image shown at 350 px. Sharp at 1×, below 2×.');
  await page.screenshot({ path: join(out, 'desktop-350.png') });
  const at350 = await snapshotExport(page, join(out, '1-desktop-350'));

  // Desktop at 1,200 px (chip).
  await page.getByRole('button', { name: 'Desktop preview' }).click();
  await page.getByRole('button', { name: '1200 (default)' }).click();
  await expect(page.getByTestId('preview-figure')).toHaveJSProperty('offsetWidth', 1200);
  if (exportW < 1200)
    await expect(page.getByTestId('sharpness')).toHaveText(
      `${fmt(exportW)} image shown at 1,200 px. This image will look soft at this size.`,
    );
  await page.screenshot({ path: join(out, 'desktop-1200.png') });
  const at1200 = await snapshotExport(page, join(out, '2-desktop-1200'));

  // Widths are remembered per preview, across view and image switches.
  await setDesktopWidth(page, 600);
  await page.getByRole('button', { name: 'Phone preview' }).click();
  await page.getByTestId('display-width-input').fill('280');
  await page.getByTestId('display-width-input').press('Enter');
  await page.locator('[data-testid=strip-item][data-name="wide-dashboard.png"] .strip-select').click();
  await page.getByRole('button', { name: 'Desktop preview' }).click();
  await expect(page.getByTestId('display-width-input')).toHaveValue('600');
  await page.getByRole('button', { name: 'Phone preview' }).click();
  await expect(page.getByTestId('display-width-input')).toHaveValue('280');
  await page.locator(`[data-testid=strip-item][data-name="${label}"] .strip-select`).click();
  const afterAll = await snapshotExport(page, join(out, '3-after-switching'));

  // Nothing about the export moved.
  for (const snap of [at350, at1200, afterAll]) {
    expect(snap.state).toEqual(baseline.state);
    expect(snap.file).toEqual(baseline.file);
    expect(snap.zip).toEqual(baseline.zip);
  }
  writeFileSync(join(out, 'result.json'), JSON.stringify({ image: IMAGE, baseline, at350, at1200, afterAll }, null, 2));
});
