import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const ROOT_DIR = path.resolve(__dirname, '../..');
const LANDING_URL = process.env.LANDING_URL ?? 'http://127.0.0.1:4173';
const GUIDES_URL = process.env.GUIDES_URL ?? 'http://127.0.0.1:4174';
const USE_EXTERNAL_URLS = Boolean(process.env.LANDING_URL || process.env.GUIDES_URL);

export default defineConfig({
  testDir: path.join(__dirname, 'tests'),
  outputDir: path.join(__dirname, 'test-results'),
  timeout: 90_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 1,
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  },
  webServer: USE_EXTERNAL_URLS
    ? undefined
    : [
        {
          command: 'bun e2e/marketing/serve-static.ts --dir apps/landing/out --port 4173',
          url: 'http://127.0.0.1:4173',
          cwd: ROOT_DIR,
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
        },
        {
          command: 'bun e2e/marketing/serve-static.ts --dir apps/guides/out --port 4174',
          url: 'http://127.0.0.1:4174',
          cwd: ROOT_DIR,
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
        },
      ],
  projects: [
    {
      name: 'landing',
      testMatch: /landing\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: LANDING_URL,
      },
    },
    {
      name: 'guides',
      testMatch: /guides\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: GUIDES_URL,
      },
    },
  ],
});
