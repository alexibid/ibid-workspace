import { resolve } from 'node:path';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      'broadcast-channel': resolve(
        import.meta.dirname,
        '../../node_modules/broadcast-channel/dist/esbrowser/index.js'
      ),
    },
  },
  test: {
    silent: true,
    onConsoleLog: () => false,
    dangerouslyIgnoreUnhandledErrors: true,
    maxWorkers: 1,
    hookTimeout: 30000,
    testTimeout: 30000,
    teardownTimeout: 10000,
    browser: {
      enabled: true,
      provider: playwright({
        launchOptions: {
          args: process.env['CI'] ? ['--disable-dev-shm-usage'] : [],
        },
      }),
      viewport: { width: 1024, height: 768 },
      headless: true,
    },
  },
});
