/**
 * Test settings: "npm test" runs every *.test.ts file in the packages.
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.{ts,tsx}'],
  },
});
