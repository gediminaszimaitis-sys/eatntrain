import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:8081',
    viewport: { width: 360, height: 740 },
    deviceScaleFactor: 2,
    trace: 'off',
    launchOptions: {
      // Pre-installed browser in the cloud sandbox; in CI the default browser is used.
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    },
  },
  webServer: {
    // Builds the sketch build (:8081, switch on) and the published build (:8082, switch off).
    command: 'node scripts/e2e-server.mjs',
    url: 'http://localhost:8081',
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
