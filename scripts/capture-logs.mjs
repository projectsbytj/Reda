/**
 * Compiles every document in samples/errors and saves Tectonic's real logs as test data.
 *
 * Run with: npm run capture-logs
 *
 * The tests in packages/core/diagnostics read these logs, so they check what Tectonic
 * really prints instead of what we believe it prints. Run this again after changing the
 * Tectonic version; "git diff" then shows what changed in its messages.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tectonicExecutablePath } from '../packages/core/compiler/tectonicLocation.ts';

const root = path.join(import.meta.dirname, '..');
const samples = path.join(root, 'samples', 'errors');
const fixtures = path.join(root, 'packages', 'core', 'diagnostics', 'fixtures');
const tectonic = tectonicExecutablePath(
  path.join(root, 'vendor', 'tectonic'),
  process.platform,
  process.arch,
);

fs.mkdirSync(fixtures, { recursive: true });
// Compile into a temporary folder, so no old log can be mistaken for a new one.
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-logs-'));

try {
  for (const file of fs.readdirSync(samples).filter((name) => name.endsWith('.tex'))) {
    const result = spawnSync(
      tectonic,
      ['-X', 'compile', '--untrusted', '--synctex', '--keep-logs', '--outdir', outDir, file],
      { cwd: samples, encoding: 'utf8' },
    );
    if (result.error) throw result.error;
    const logName = file.replace(/\.tex$/, '.log');
    fs.copyFileSync(path.join(outDir, logName), path.join(fixtures, logName));
    // When another program cannot start, the reason is only in what Tectonic prints.
    const output = `${result.stdout}${result.stderr}`.replaceAll(outDir, '.build');
    if (result.status !== 0 && output.includes('note: Running external tool')) {
      const lines = output.split(/\r?\n/).filter((line) => !line.startsWith('note: downloading'));
      fs.writeFileSync(path.join(fixtures, file.replace(/\.tex$/, '.output')), lines.join('\n'));
    }
    console.log(`${logName}: exit code ${result.status}`);
  }
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
