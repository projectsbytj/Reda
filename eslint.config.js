/**
 * ESLint settings: finds likely mistakes in the code.
 *
 * It also enforces the two most important design rules automatically, so breaking one
 * by accident fails "npm run lint".
 */

import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['**/out/', '**/dist/', '**/.generated/', 'vendor/', 'docs/plan/']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.mjs', '*.js', '*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['packages/app/renderer/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']],
  },
  {
    // Design rule 2: core and the MCP server must work without the desktop app.
    files: ['packages/core/**/*.ts', 'packages/mcp/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['electron', 'electron/*', 'react', 'react/*', 'react-dom', 'react-dom/*'],
              message: 'core and mcp must not depend on Electron or React (design rule 2).',
            },
          ],
        },
      ],
    },
  },
  {
    // Design rule 5: the interface reaches the system only through window.reda.
    files: ['packages/app/renderer/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['electron', 'electron/*', 'node:*'],
              message: 'The renderer must use window.reda instead (design rule 5).',
            },
          ],
        },
      ],
    },
  },
  // Last, so it can switch off rules that would argue with Prettier about layout.
  prettier,
);
