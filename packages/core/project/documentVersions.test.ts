/** Tests saving every version when the compiler has to be stopped. A stand-in replaces it. */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { CompilerAdapter } from '../compiler/compilerAdapter.ts';
import { changeVersions } from '../latex/versions.ts';
import { compileVersions } from './documentVersions.ts';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-versions-'));
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

const TEXT = '\\documentclass{article}\n\\begin{document}\nText.\n\\end{document}\n';
const edit = changeVersions(TEXT, { kind: 'add', name: 'Full' })!.changes[0]!;
fs.writeFileSync(
  path.join(folder, 'main.tex'),
  TEXT.slice(0, edit.from) + edit.insert + TEXT.slice(edit.to),
);

/** Compiles until someone stops it. */
const endless: CompilerAdapter = {
  name: 'Stand-in',
  compile: async ({ signal }) => {
    if (!signal!.aborted) {
      await new Promise((resolve) => signal!.addEventListener('abort', resolve));
    }
    return {
      success: false,
      pdfPath: '',
      log: '',
      output: '',
      exitCode: null,
      durationMs: 0,
      offline: false,
      notDownloaded: [],
    };
  },
};

describe('compileVersions', () => {
  it('has the time limit, and does not call it an error in the document', async () => {
    const made = compileVersions(endless, folder, 'main.tex', { timeLimitMs: 50 });
    await expect(made).rejects.toThrow('The version Full took longer than');
  });

  it('can be stopped', async () => {
    const made = compileVersions(endless, folder, 'main.tex', { signal: AbortSignal.abort() });
    await expect(made).rejects.toThrow('You stopped the compile, so no version was saved.');
  });
});
