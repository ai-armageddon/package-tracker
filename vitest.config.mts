import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Carrier parsers format timestamps in the process time zone; pin it so
    // fixture expectations are identical on every machine and in CI.
    env: { TZ: 'UTC' },
  },
});
