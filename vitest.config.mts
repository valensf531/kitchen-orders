import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    /* PGlite y los tests de esquema son más lentos que la lógica pura:
       el default de 5s provoca timeouts falsos en CI/local. */
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
