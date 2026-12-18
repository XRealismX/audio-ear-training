import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/pwa',
  timeout: 60000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3401',
    headless: true,
  },
  webServer: {
    command: 'npm run preview -- --port 3401 --strictPort',
    url: 'http://localhost:3401',
    reuseExistingServer: false,
    timeout: 30000,
  },
  projects: [
    {
      name: 'chromium-pwa',
      use: {
        browserName: 'chromium',
        launchOptions: {
          args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
        },
      },
    },
  ],
});
