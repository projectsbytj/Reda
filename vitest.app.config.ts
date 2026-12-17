/**
 * Settings for "npm run test:app": opens the real app and uses it like a person would.
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/app/e2e/**/*.e2e.ts'],
    // The first compile on a computer downloads LaTeX packages, which can take a minute.
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
