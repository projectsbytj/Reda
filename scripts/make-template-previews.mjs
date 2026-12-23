/**
 * Draws the first page of every built-in template, for the window "New document".
 *
 * Run with: npm run make-template-previews   (after a change to packages/app/templates)
 *
 * It uses the compiler that Reda ships, so it also shows that every template works with it.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TectonicAdapter } from '../packages/core/compiler/tectonicAdapter.ts';
import { tectonicExecutablePath } from '../packages/core/compiler/tectonicLocation.ts';
import { renderPage } from '../packages/core/pdf/renderPage.ts';

const root = path.join(import.meta.dirname, '..');
const templates = path.join(root, 'packages/app/templates');
const compiler = new TectonicAdapter(
  tectonicExecutablePath(path.join(root, 'vendor/tectonic'), process.platform, process.arch),
);

const work = await fs.mkdtemp(path.join(os.tmpdir(), 'reda-previews-'));
try {
  for (const name of await fs.readdir(templates)) {
    const texFile = path.join(work, `${name}.tex`);
    await fs.copyFile(path.join(templates, name, 'main.tex'), texFile);
    const result = await compiler.compile({ texFile });
    if (!result.success) throw new Error(`${name} does not compile:\n${result.output}`);
    const { png, pages } = await renderPage(result.pdfPath, 1);
    await fs.writeFile(path.join(templates, name, 'preview.png'), png);
    console.log(`${name}: ${pages} page(s), ${(png.length / 1024).toFixed(0)} KB`);
  }
} finally {
  await fs.rm(work, { recursive: true, force: true });
}
