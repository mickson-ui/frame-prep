import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Release QA walkthrough: import → crop → presets → previews → export → upscale prompt.
// At each step: no horizontal overflow, no clipped or off-screen controls, touch targets,
// and (once) a visible focus indicator on every keyboard stop.
const S = resolve('samples');
const FILES = ['portrait-mobile.png', 'transparent-ui.png', 'small-card.png', 'rotated-exif6.jpg', 'broken.png'].map((f) => join(S, f));

interface Issue { step: string; kind: string; what: string }

async function audit(page: Page, step: string, issues: Issue[], touch: boolean) {
  const found = await page.evaluate(
    ({ touch }) => {
      const out: { kind: string; what: string }[] = [];
      const vw = window.innerWidth;
      const overflow = document.documentElement.scrollWidth - vw;
      if (overflow > 0) out.push({ kind: 'overflow', what: `page scrolls sideways by ${overflow}px` });
      const label = (el: Element) =>
        (el as HTMLElement).dataset.testid || el.id || el.getAttribute('aria-label') || (el.textContent || '').trim().slice(0, 30) || el.tagName;
      const dialog = document.querySelector('dialog[open]');
      const scope = dialog ?? document;
      const els = Array.from(scope.querySelectorAll<HTMLElement>('button, input:not([type=hidden]):not([hidden]), [role=application], a[href], .segmented label'));
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue; // not rendered
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || (el as HTMLInputElement).type === 'radio') continue;
        // Items inside a sideways-scrolling list (the phone image strip) are reachable by scrolling, not clipped.
        const scroller = el.parentElement?.closest('.strip-list');
        const inScroller = !!scroller && getComputedStyle(scroller).overflowX !== 'visible';
        if (!inScroller && (r.left < -1 || r.right > vw + 1)) out.push({ kind: 'offscreen', what: `${label(el)} spans ${Math.round(r.left)}–${Math.round(r.right)} of ${vw}` });
        if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 1 && !el.classList.contains('strip-select'))
          out.push({ kind: 'clipped', what: `${label(el)} text ${el.scrollWidth}px in ${el.clientWidth}px` });
        if (touch && !el.matches('[role=application]')) {
          // A checkbox's target is its whole label.
          const t = (el as HTMLInputElement).type === 'checkbox' && el.closest('label') ? el.closest('label')!.getBoundingClientRect() : r;
          const min = Math.min(t.width, t.height);
          const isRange = (el as HTMLInputElement).type === 'range';
          const h = isRange ? t.height : min;
          if (h < 43.5) out.push({ kind: 'touch-target', what: `${label(el)} ${Math.round(t.width)}×${Math.round(t.height)}` });
        }
      }
      // Image details must not be cut off (only the filename may ellipsize; it has a tooltip).
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('.strip-meta > span:not(.strip-name)'))) {
        if (el.offsetParent && el.scrollWidth > el.clientWidth + 1)
          out.push({ kind: 'truncated', what: `${el.closest('[data-name]')?.getAttribute('data-name')}: "${el.textContent}"` });
      }
      return out;
    },
    { touch },
  );
  for (const f of found) issues.push({ step, ...f });
}

async function focusAudit(page: Page, issues: Issue[]) {
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none';
      const parent = el.closest('label');
      const pcs = parent ? getComputedStyle(parent) : null;
      const parentRing = !!pcs && pcs.outlineStyle !== 'none' && parseFloat(pcs.outlineWidth) > 0;
      const rect = el.getBoundingClientRect();
      return {
        id: el.dataset.testid || el.id || el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30) || el.tagName,
        ok: ring || parentRing,
        onscreen: rect.bottom > 0 && rect.top < window.innerHeight,
      };
    });
    if (!r) continue;
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    if (!r.ok) issues.push({ step: 'keyboard', kind: 'no-focus-ring', what: r.id });
    if (!r.onscreen) issues.push({ step: 'keyboard', kind: 'focus-offscreen', what: r.id });
  }
  return [...seen];
}

test('release QA walkthrough: layout, overflow, touch targets, focus', async ({ page }, info) => {
  const touch = !!info.project.use.hasTouch;
  const dir = resolve('test-output', 'qa-layout', info.project.name);
  mkdirSync(dir, { recursive: true });
  const issues: Issue[] = [];
  const step = async (name: string) => {
    await audit(page, name, issues, touch);
    await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
  };

  await page.goto('/');
  await step('01-empty');
  await page.getByTestId('file-input').setInputFiles(FILES);
  await expect(page.locator('[data-testid=strip-item][data-status=ready]')).toHaveCount(4, { timeout: 20_000 });
  await expect(page.locator('[data-testid=strip-item][data-status=error]')).toHaveCount(1);
  await step('02-imported');

  await page.locator('.segmented label', { hasText: '16:9' }).click();
  await step('03-crop-16x9');

  for (const p of ['whatsapp', 'portfolio', 'reel'] as const) {
    await page.getByTestId(`preset-${p}`).click();
    await expect(page.getByTestId(`preset-${p}`)).toHaveAttribute('aria-pressed', 'true');
    await step(`04-preset-${p}`);
  }

  await page.getByRole('button', { name: 'Phone preview' }).click();
  await step('05-preview-phone');
  await page.getByRole('button', { name: 'Desktop preview' }).click();
  await step('06-preview-desktop');
  await page.getByRole('button', { name: 'Crop', exact: true }).click();

  // Export a normal Reel Cover, then the upscale prompt for the small image.
  await page.locator('[data-testid=strip-item][data-name="portrait-mobile.png"] .strip-select').click();
  await expect(page.getByTestId('out-size')).not.toHaveAttribute('data-bytes', '', { timeout: 30_000 });
  await step('07-export-ready');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').click()]);
  expect(dl.suggestedFilename()).toBe('portrait-mobile_reel_1080x1920.jpg');
  await page.locator('[data-testid=strip-item][data-name="small-card.png"] .strip-select').click();
  await expect(page.getByTestId('upscale-warning')).toBeVisible();
  await step('08-upscale-warning');
  await page.getByTestId('download-one').click();
  await expect(page.getByTestId('upscale-dialog')).toBeVisible();
  const box = (await page.getByTestId('upscale-dialog').boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
  await step('09-upscale-prompt');
  await page.keyboard.press('Escape');

  // Keyboard: every stop shows a focus indicator.
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  const stops = await focusAudit(page, issues);

  writeFileSync(join(dir, 'issues.json'), JSON.stringify({ stops, issues }, null, 2));
  expect(issues, JSON.stringify(issues, null, 2)).toEqual([]);
});
