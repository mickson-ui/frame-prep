import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5299', acceptDownloads: true },
  // Tests run against the production build (vite build + vite preview), not the dev server.
  webServer: { command: 'npm run build && npx vite preview --port 5299 --strictPort', url: 'http://localhost:5299', reuseExistingServer: false, timeout: 120_000 },
  projects: [
    {
      name: 'desktop-chrome',
      use: { channel: 'chrome', viewport: { width: 1440, height: 900 } },
    },
    {
      // iPad-class landscape: 1,180 × 820, touch.
      name: 'tablet-landscape-chrome',
      use: { channel: 'chrome', viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true },
    },
    {
      name: 'phone-chrome',
      use: { channel: 'chrome', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
    },
    // Playwright's WebKit build (close to Safari's engine, but not Safari) for focused download and branding checks.
    {
      name: 'desktop-webkit',
      testMatch: /(zip-names|brand|reel-label|reel-encode-race)\.spec\.ts/,
      use: { browserName: 'webkit', viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'phone-webkit',
      testMatch: /(zip-names|brand|reel-label|reel-encode-race)\.spec\.ts/,
      use: { browserName: 'webkit', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
    },
  ],
});
