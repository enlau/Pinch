import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
  testDir: './src/test/e2e',
  testMatch: 'performance.spec.ts',
  workers: 1,
  timeout: 120_000,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4174', ...devices['Desktop Chrome'] },
  webServer: [
    {
      command:
        'npm run build:performance && npx vite preview --outDir dist-performance --host 127.0.0.1 --port 4174 --strictPort',
      url: 'http://127.0.0.1:4174/performance.html',
      timeout: 120_000,
    },
    {
      command: 'node scripts/test-api.mjs',
      url: 'http://127.0.0.1:4181/health',
      reuseExistingServer: false,
    },
  ],
})
