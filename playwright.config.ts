import { defineConfig, devices } from '@playwright/test';
import {
  DEFAULT_E2E_DATABASE_URL,
  resolveBrowserE2eDatabaseUrl,
  assertBrowserSafeDatabase,
} from './e2e/browser/db-guard';

/** Isolated admin for browser E2E — never inherit dev .env credentials. */
const PLAYWRIGHT_ADMIN_EMAIL = 'admin@test.local';
const PLAYWRIGHT_ADMIN_PASSWORD = 'TestAdmin123!';
process.env.ADMIN_EMAIL = PLAYWRIGHT_ADMIN_EMAIL;
process.env.ADMIN_PASSWORD = PLAYWRIGHT_ADMIN_PASSWORD;

/** Never let Playwright inherit production DATABASE_URL from root .env. */
const PLAYWRIGHT_DATABASE_URL = resolveBrowserE2eDatabaseUrl(
  process.env.E2E_DATABASE_URL || DEFAULT_E2E_DATABASE_URL,
);
assertBrowserSafeDatabase(PLAYWRIGHT_DATABASE_URL);
process.env.E2E_DATABASE_URL = PLAYWRIGHT_DATABASE_URL;
process.env.DATABASE_URL = PLAYWRIGHT_DATABASE_URL;

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173';
const apiURL = process.env.PLAYWRIGHT_API_URL ?? 'http://localhost:3001';
const apiPort = process.env.PLAYWRIGHT_API_PORT ?? (new URL(apiURL).port || '3001');
const clientPort = process.env.PLAYWRIGHT_CLIENT_PORT ?? (new URL(baseURL).port || '5173');

/** Reusing a local API is unsafe unless it was started against longhua_e2e. */
const reuseExistingServer =
  process.env.PLAYWRIGHT_REUSE_SERVER === '1' && !process.env.CI;

export default defineConfig({
  testDir: './e2e/browser',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'e2e/browser/report.json' }]],
  timeout: 120_000,
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  globalSetup: './e2e/browser/global-setup.ts',
  globalTeardown: './e2e/browser/global-teardown.ts',
  webServer: [
    {
      // Schema for longhua_e2e is maintained separately; do not run production migrations here
      // (half-applied migration history on the e2e DB must not block browser isolation).
      command: 'npm run start:prod --prefix apps/api',
      url: `${apiURL}/api/health`,
      reuseExistingServer,
      timeout: 180_000,
      env: {
        ...process.env,
        PORT: apiPort,
        NODE_ENV: 'test',
        DATABASE_URL: PLAYWRIGHT_DATABASE_URL,
        E2E_DATABASE_URL: PLAYWRIGHT_DATABASE_URL,
        // Skip TypeORM migrationsRun against longhua_e2e (schema already present).
        E2E_SYNC_SCHEMA: 'true',
        E2E_DROP_SCHEMA: 'false',
        // Keep storage root from host env if present; otherwise a writable temp path.
        UPLOADS_DIR:
          process.env.UPLOADS_DIR
          || process.env.PLAYWRIGHT_UPLOADS_DIR
          || '/tmp/longhua-e2e-uploads',
        SERVE_FRONTEND: 'false',
        ENABLE_CRON: 'false',
        TELEGRAM_ENABLED: 'false',
        ADMIN_EMAIL: PLAYWRIGHT_ADMIN_EMAIL,
        ADMIN_PASSWORD: PLAYWRIGHT_ADMIN_PASSWORD,
        MAIL_PASS: '',
        SMTP_PASSWORD: '',
        MAIL_USER: '',
        E2E_STUB_MAIL: 'true',
      },
    },
    {
      command: `npm run dev:client -- --host 127.0.0.1 --port ${clientPort} --strictPort`,
      url: `${baseURL}/login`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        ...process.env,
        VITE_API_PROXY_TARGET: apiURL,
      },
    },
  ],
});
