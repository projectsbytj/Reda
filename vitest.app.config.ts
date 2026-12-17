/**
 * Settings for "npm run test:app": opens the real app and uses it like a person would.
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/e2e/**/*.e2e.ts'],
    // One window at a time: they would take the keyboard from each other, and Windows does
    // not draw a window that is covered by another one.
    fileParallelism: false,
    // The first compile on a computer downloads LaTeX packages, which can take a minute.
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
