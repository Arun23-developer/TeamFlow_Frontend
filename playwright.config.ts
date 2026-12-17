import { defineConfig, devices } from '@playwright/test';

const e2eEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string'
  )
);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  timeout: 60000,
  expect: {
    timeout: 15000,
  },
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:3005',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'npm --prefix ../teamflow_backend run dev',
      url: 'http://localhost:5005/api/health',
      env: {
        ...e2eEnv,
        PORT: '5005',
        CLIENT_URL: 'http://localhost:3005',
      },
      reuseExistingServer: !process.env.CI,
      timeout: 120000,
    },
    {
      command: 'npm run dev -- --port 3005',
      url: 'http://localhost:3005/login',
      env: {
        ...e2eEnv,
        API_URL: 'http://localhost:5005',
      },
      reuseExistingServer: !process.env.CI,
      timeout: 120000,
    },
  ],
});
