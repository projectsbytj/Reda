/**
 * Compiles one .tex file with the downloaded Tectonic, from the command line.
 *
 * Run with: npm run tectonic -- samples/hello.tex
 *
 * This checks the compiler without the app. It uses the flags planned for the app;
 * the app itself will use the TectonicAdapter in packages/core (Phase 1).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tectonicExecutablePath } from '../packages/core/compiler/tectonicLocation.ts';

const vendorRoot = path.join(import.meta.dirname, '..', 'vendor', 'tectonic');
const executable = tectonicExecutablePath(vendorRoot, process.platform, process.arch);
const input = process.argv[2];

if (!input) {
  console.error('Usage: npm run tectonic -- path/to/document.tex');
  process.exit(2);
}
if (!fs.existsSync(executable)) {
  console.error('Tectonic is not downloaded yet. Run: npm run fetch-tectonic');
  process.exit(2);
}

// Output goes to a hidden .build folder next to the document, so the user's folder
// stays clean. Tectonic does not create the folder itself.
const outDir = path.join(path.dirname(path.resolve(input)), '.build');
fs.mkdirSync(outDir, { recursive: true });

const started = performance.now();
const result = spawnSync(
  executable,
  ['-X', 'compile', '--synctex', '--keep-logs', '--outdir', outDir, input],
  { stdio: 'inherit' },
);
if (result.error) {
  console.error(result.error.message);
}

console.log(
  `Exit code ${result.status} after ${((performance.now() - started) / 1000).toFixed(1)} s`,
);
process.exitCode = result.status ?? 1;
