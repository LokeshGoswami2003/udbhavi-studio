import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  workers: 1,
  use: {
    channel: process.platform === 'win32' ? 'chrome' : undefined,
    viewport: { width: 1440, height: 900 },
  },
  timeout: 60000,
})
