import { defineConfig, devices } from '@playwright/test'

// Pruebas en Chromium real contra la app COMPILADA (dist/), con el mismo
// camino de código que en el celular. Uso: npm run test:navegador
export default defineConfig({
  testDir: 'tests/navegador',
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
    ...(process.env.CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.CHROMIUM_PATH } } : {}),
  },
  projects: [
    { name: 'escritorio', use: {} },
    { name: 'android', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'node tests/navegador/servidor.mjs',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
  },
})
