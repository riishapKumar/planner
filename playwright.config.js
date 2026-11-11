import { defineConfig } from '@playwright/test';
import process from 'node:process';

const projects = ['chromium', 'webkit'].flatMap(browserName =>
  ['light', 'dark'].flatMap(theme => [
    { name: `${browserName}-${theme}-desktop`, use: { browserName, viewport: { width: 1440, height: 1000 }, colorScheme: theme }, metadata: { theme } },
    { name: `${browserName}-${theme}-phone`, use: { browserName, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, colorScheme: theme }, metadata: { theme } },
  ])
);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 3,
  timeout: 30000,
  expect: { timeout: 6000 },
  reporter: [['list'], ['html', { open: 'never' }], ['json', { outputFile: 'test-results/results.json' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    timezoneId: 'America/Los_Angeles',
    locale: 'en-US',
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
  },
  projects,
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    // The insecure-origin regression resolves this test-only hostname to the
    // loopback-bound preview. Production Vite host permissions stay unchanged.
    env: { __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: 'planner.test' },
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 30000,
  },
});
