import { defineConfig } from '@playwright/test';

/**
 * PDF user guides: screenshots of the real app (optimized build, emulators
 * filled with the sample edition), laid out with the text of
 * src/app/features/help/guides.ts. Run with `npm run guides`; the PDFs land in
 * guides-pdf/.
 */
const PORT = 4310;

export default defineConfig({
  testDir: '.',
  testMatch: '*.screens.ts',
  outputDir: '../../test-results/screens',
  globalSetup: '../global-setup.ts',
  workers: 1,
  timeout: 10 * 60_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'fr-FR',
    timezoneId: 'Africa/Tunis',
  },
  webServer: {
    command: `node e2e/serve.mjs dist/e2e`,
    cwd: '../..',
    url: `http://127.0.0.1:${PORT}/auth/login`,
    env: { PORT: String(PORT) },
    reuseExistingServer: true,
  },
});
