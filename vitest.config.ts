/**
 * Test settings: "npm test" runs every *.test.ts file in the packages. The slower tests that
 * open the real app have their own settings in vitest.app.config.ts.
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.{ts,tsx}'],
  },
});
