import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'
export default defineConfig({
  testDir: 'browser',
  use: { baseURL },
  webServer: { command: 'node scripts/serve.js --preview', env: { PORT: '4173' }, url: baseURL },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 } } },
    { name: 'phone', use: { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true } },
  ],
})
