import { defineConfig, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Browser tests (Integrata Standard: vitest + Playwright). Run: npm run test:e2e  (first time: npx playwright install chromium)
 * They start their own server on port 4100 against a separate database whose name ends in _e2e, reset on every run:
 * E2E_DATABASE_URL, else server/.env's DATABASE_URL with "_e2e" added to the database name.
 */
const PORT = 4100;
const fromEnvFile = () => {
  try { const m = readFileSync('server/.env', 'utf8').match(/^DATABASE_URL=(.+)$/m); return m ? m[1].trim().replace(/\/([^/?]+)(\?|$)/, '/$1_e2e$2') : undefined; } catch { return undefined; }
};
const DB = process.env.E2E_DATABASE_URL ?? fromEnvFile() ?? 'postgres://postgres:postgres@localhost:5432/secretarial_e2e';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', screenshot: 'only-on-failure', ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } },
  webServer: {
    command: 'npm run -w server e2e:start',
    url: `http://localhost:${PORT}/api/health`,
    timeout: 120_000,
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'pipe',
    env: {
      NODE_ENV: 'development', PORT: String(PORT), DATABASE_URL: DB, APP_BASE_URL: `http://localhost:${PORT}`,
      JOBS: 'off', E2E_NO_RATE_LIMITS: 'true', EXTRACT_DRIVER: 'mock', PAYMENTS_DRIVER: 'mock', PLATFORM_ADMINS: 'admin@demo.in', LOG_LEVEL: 'warn',
    },
  },
});
