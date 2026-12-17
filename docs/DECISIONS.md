# Decisions

Every choice made while building, with the reason. The overall plan is separate.

## Phase 0 (2026-12-16)

### Differences from the plan

| Plan                                                       | What we do                                        | Reason                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------- |
| Latest versions                                            | TypeScript 6.0.3 instead of 7.0.2                 | typescript-eslint 8.76.0, which checks our code, supports only versions below 6.1 |
| Scaffold with the electron-vite template, then restructure | Wrote the same parts directly in the final layout | Avoids generating files and then moving or deleting most of them                  |

### Structure

- **The app uses core's TypeScript files directly.** There is no separate build step for core, so
  a change in core shows up at once. Node.js can run these files too, which lets
  `scripts/*.mjs` share code with the app.
- **All libraries are devDependencies.** The build copies the code it needs into `out/`, so the
  packaged app needs no `node_modules`. Consequence: check security with plain `npm audit`,
  because `npm audit --omit=dev` skips everything.
- **The preload script is built as CommonJS (`.cjs`).** Electron's sandbox requires it.
- **ESLint enforces two design rules:** core and mcp cannot import Electron or React, and the
  interface cannot import Electron or Node.js.

### Tectonic

- **Version 0.17.0**, the newest numbered release. The newer "continuous" build changes without
  notice, so it cannot be pinned.
- **Windows: `msvc` build. Linux: `musl` build**, which includes the libraries it needs and
  therefore depends less on the Linux distribution.
- The SHA-256 checksums in `scripts/fetch-tectonic.mjs` come from GitHub's release data.

### Security warnings

`npm audit` reports 13 issues (12 moderate, 1 high), all in electron-builder's own dependencies.
It runs only on the developer's computer and is not part of the app. The suggested fix is a
downgrade to 25.1.0, so we keep 26.18.0 and look again in Phase 5.

### Pinned versions

| Package                   | Version | License    | Used for                                   |
| ------------------------- | ------- | ---------- | ------------------------------------------ |
| electron                  | 45.8.1  | MIT        | Desktop window                             |
| electron-vite             | 6.0.0   | MIT        | Development server and builds              |
| vite                      | 8.4.4   | MIT        | Used by electron-vite                      |
| @vitejs/plugin-react      | 6.3.1   | MIT        | React support in Vite                      |
| electron-builder          | 26.18.0 | MIT        | Packaging                                  |
| react, react-dom          | 19.3.1  | MIT        | Interface                                  |
| typescript                | 6.0.3   | Apache-2.0 | Type checking                              |
| vitest                    | 5.1.2   | MIT        | Tests                                      |
| eslint                    | 10.17.0 | MIT        | Finding mistakes                           |
| @eslint/js                | 10.0.1  | MIT        | ESLint's basic rules                       |
| typescript-eslint         | 8.76.0  | MIT        | ESLint for TypeScript                      |
| eslint-plugin-react-hooks | 7.1.1   | MIT        | ESLint rules for React                     |
| eslint-config-prettier    | 10.2.0  | MIT        | Stops ESLint and Prettier from disagreeing |
| globals                   | 17.15.0 | MIT        | Names ESLint should know                   |
| prettier                  | 3.10.3  | MIT        | Formatting                                 |
| @types/node               | 24.19.5 | MIT        | Types for Node.js                          |
| @types/react              | 19.3.4  | MIT        | Types for React                            |
| @types/react-dom          | 19.3.0  | MIT        | Types for React                            |

### Decided for Phase 1

- **Tectonic always runs with `--untrusted`.** A document from someone else then cannot start
  programs on the computer. Packages that need to, such as `minted`, will not work.
- **shadcn/ui with Tailwind CSS** for the interface components. Chosen "for now", so it can be
  reconsidered.
- **The GitHub repository is private for now.** Auto-update (Phase 5) needs a public one.
