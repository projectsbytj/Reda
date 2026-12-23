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

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';
import { librariesOf, licenseTexts } from '../../scripts/licenseNotices.ts';

const here = import.meta.dirname;

// pdf.js loads some data files (fonts, character tables, image decoders) only when a PDF
// needs them, so the build cannot find them by itself. Everything in this generated folder
// is served next to the page, during development and in the packaged app.
const publicDir = path.join(here, '.generated/public');
const pdfjs = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
for (const folder of ['cmaps', 'iccs', 'standard_fonts', 'wasm']) {
  fs.cpSync(path.join(pdfjs, folder), path.join(publicDir, 'pdfjs', folder), {
    recursive: true,
  });
}

/** Writes the license texts of the libraries in one part of the app, for the installer. */
function licenses(part: string): Plugin {
  return {
    name: 'reda-licenses',
    apply: 'build',
    writeBundle(_options, output) {
      const ids = Object.values(output).flatMap((file) =>
        file.type === 'chunk' ? file.moduleIds : [],
      );
      const folder = path.join(here, '.generated/licenses');
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, `${part}.md`), `${licenseTexts(librariesOf(ids))}\n`);
    },
  };
}

export default defineConfig({
  main: {
    plugins: [licenses('main')],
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
    publicDir,
    plugins: [react(), tailwindcss(), licenses('interface')],
    build: {
      rolldownOptions: { input: path.join(here, 'renderer/index.html') },
    },
  },
});
