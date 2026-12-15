import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests: the real app (optimized build, emulator settings) against the
 * Firebase emulators filled by `npm run seed`. Run with `npm run e2e`.
 *  - desktop: every test, Chromium.
 *  - iphone:  tests tagged @mobile, WebKit (Safari's engine) on an iPhone screen.
 */
const CI = !!process.env['CI'];
const PORT = 4310;

export default defineConfig({
  testDir: '.',
  testMatch: '*.e2e.ts',
  outputDir: '../test-results',
  globalSetup: './global-setup.ts',
  // One worker: the tests share one seeded edition, and the emulators are a single process.
  workers: 1,
  retries: CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: CI,
  reporter: CI ? [['github'], ['html', { open: 'never', outputFolder: '../playwright-report' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'fr-FR',
    timezoneId: 'Africa/Tunis',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } } },
    {
      name: 'iphone',
      use: { ...devices['iPhone 14'] },
      grep: /@mobile/,
      // The Windows build of WebKit cannot resend a request on a keep-alive connection that the
      // emulators closed (Safari and the Linux build can): signed-in tests run on iPhone in CI only.
      grepInvert: process.platform === 'win32' ? /@signed-in/ : undefined,
    },
  ],
  webServer: {
    command: `node e2e/serve.mjs dist/e2e`,
    cwd: '..',
    url: `http://127.0.0.1:${PORT}/auth/login`,
    env: { PORT: String(PORT) },
    reuseExistingServer: !CI,
  },
});
