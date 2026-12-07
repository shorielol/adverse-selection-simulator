import { defineConfig } from '@playwright/test'

const PORT = 4747
const LOCAL_URL = `http://localhost:${PORT}/`

// Set SITE_URL, with its trailing slash, to test a deployed copy instead of a local build.
const siteUrl = process.env.SITE_URL

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  use: { baseURL: siteUrl ?? LOCAL_URL, viewport: { width: 1440, height: 900 } },
  webServer: siteUrl
    ? undefined
    : {
        command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
        url: LOCAL_URL,
      },
})
