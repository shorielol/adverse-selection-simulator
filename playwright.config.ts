import { defineConfig } from '@playwright/test'

const PORT = 4747

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1440, height: 900 } },
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
  },
})
