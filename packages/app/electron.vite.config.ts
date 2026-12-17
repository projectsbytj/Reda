/**
 * Build settings for the three parts of the app: main, preload and renderer.
 *
 * The entry files are named here because this repository keeps the three folders
 * directly in packages/app, while electron-vite expects them in src/ by default.
 *
 * Every library is a devDependency in package.json, so the build copies the code it
 * uses into out/. The packaged app then needs no node_modules folder, which avoids
 * the trouble packaging tools have with npm workspaces.
 */

import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const here = import.meta.dirname;

export default defineConfig({
  main: {
    build: {
      rolldownOptions: { input: path.join(here, 'main/index.ts') },
    },
  },
  preload: {
    build: {
      rolldownOptions: {
        input: path.join(here, 'preload/index.ts'),
        // Electron's sandbox only accepts preload scripts in the older CommonJS
        // format, and the .cjs ending marks the file as such.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: path.join(here, 'renderer'),
    plugins: [react()],
    build: {
      rolldownOptions: { input: path.join(here, 'renderer/index.html') },
    },
  },
});
