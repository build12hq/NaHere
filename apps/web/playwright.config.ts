import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:3000',
    screenshot: 'only-on-failure',
    launchOptions: process.env.NAHERE_CHROMIUM_PATH ? {
      executablePath: process.env.NAHERE_CHROMIUM_PATH,
      args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'],
    } : {},
  },
  projects: [
    { name:'desktop-chromium', use: { ...devices['Desktop Chrome'], defaultBrowserType:'chromium' } },
    { name:'mobile-chromium', use: { ...devices['Pixel 7'], defaultBrowserType:'chromium' } },
  ],
});
