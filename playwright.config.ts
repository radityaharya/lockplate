import fs from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173'
const useExternalServer = Boolean(process.env.E2E_BASE_URL)

function resolveChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  }
  if (process.env.CI) {
    return undefined
  }
  for (const candidate of [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ]) {
    if (fs.existsSync(candidate)) return candidate
  }
  return undefined
}

const executablePath = resolveChromiumExecutable()

export default defineConfig({
  testDir: './e2e',
  // Tests inside a spec file stay sequential (shared live OpenBao state), but separate spec
  // files are isolated and run in parallel: ~40s serial → ~12s.
  fullyParallel: false,
  workers: process.env.CI ? 2 : 4,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    viewport: { width: 1440, height: 900 },
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(executablePath ? { launchOptions: { executablePath } } : {}),
      },
    },
  ],
  webServer: useExternalServer
    ? undefined
    : {
        command:
          'bun --bun node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort',
        url: 'http://127.0.0.1:4173/login',
        reuseExistingServer: true,
        timeout: 30_000,
      },
})
