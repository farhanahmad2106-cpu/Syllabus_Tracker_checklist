import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

function resolveBackendPython(): string {
  if (process.env.E2E_PYTHON && process.env.E2E_PYTHON.trim() !== '') {
    return process.env.E2E_PYTHON.trim();
  }
  const winVenvPython = path.resolve(repoRoot, 'backend', 'venv', 'Scripts', 'python.exe');
  if (fs.existsSync(winVenvPython)) {
    return `"${winVenvPython}"`;
  }
  const unixVenvPython = path.resolve(repoRoot, 'backend', 'venv', 'bin', 'python');
  if (fs.existsSync(unixVenvPython)) {
    return `"${unixVenvPython}"`;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

const backendRunner = path.resolve(repoRoot, 'scripts', 'run_e2e_backend.py');
const backendCommand = `${resolveBackendPython()} "${backendRunner}"`;
const frontendCommand =
  process.env.PW_SKIP_BUILD === '1'
    ? 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort'
    : 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort';

export default defineConfig({
  testDir: './e2e',
  /* Shared SQLite backend across isolated contexts: run tests sequentially to avoid DB lock races. */
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
  ],
  outputDir: 'test-results',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
  },
  projects: [
    {
      name: 'desktop-chromium',
      testIgnore: ['**/mobile-viewport-audit.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        browserName: 'chromium',
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      },
    },
    {
      name: 'mobile-chromium',
      use: {
        ...devices['Pixel 5'],
        browserName: 'chromium',
        viewport: { width: 360, height: 800 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: [
    {
      command: backendCommand,
      cwd: repoRoot,
      url: 'http://127.0.0.1:8000/ready',
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        EXTRACTION_PROVIDER: 'rule_based',
        ENVIRONMENT: 'test',
        E2E_TESTING: '1',
        APP_SECRET_KEY: 'e2e_deterministic_secret_key_for_playwright_only_32b',
        CORS_ORIGINS: 'http://127.0.0.1:4173,http://localhost:4173',
        E2E_BACKEND_HOST: '127.0.0.1',
        E2E_BACKEND_PORT: '8000',
      },
    },
    {
      command: frontendCommand,
      cwd: __dirname,
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        VITE_API_BASE_URL: 'http://127.0.0.1:8000/api',
      },
    },
  ],
});
