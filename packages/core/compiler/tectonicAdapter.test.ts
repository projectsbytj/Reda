/**
 * Tests for tectonicAdapter.ts.
 *
 * Most use a stand-in program. The last one runs the real Tectonic and is skipped when it
 * has not been downloaded (npm run fetch-tectonic).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { compileDocument } from '../compileDocument.ts';
import type { CompileProgress } from './compilerAdapter.ts';
import { readTectonicLine, TectonicAdapter } from './tectonicAdapter.ts';
import { tectonicExecutablePath } from './tectonicLocation.ts';

// The space in the folder name is deliberate: many real folders have one.
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda test '));
const fake = new TectonicAdapter(process.execPath, [
  path.join(import.meta.dirname, 'fakeTectonic.mjs'),
]);

/** Creates a document and returns its path. */
function createDocument(name: string, text = ''): string {
  const file = path.join(folder, `${name}.tex`);
  fs.writeFileSync(file, text);
  return file;
}

afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

describe('readTectonicLine', () => {
  it('only counts the last failed attempt as a failed download', () => {
    const line = (attempt: number) =>
      readTectonicLine(`warning: failure fetching "a.sty" from network (${attempt}/3)`).kind;
    expect([line(1), line(2), line(3)]).toEqual(['progress', 'progress', 'download-failed']);
  });
});

describe('TectonicAdapter', () => {
  it('reports progress, the log and the PDF path', async () => {
    const progress: CompileProgress[] = [];
    const result = await fake.compile({
      texFile: createDocument('good'),
      onProgress: (step) => progress.push(step),
    });
    expect(result).toMatchObject({
      success: true,
      exitCode: 0,
      offline: false,
      pdfPath: path.join(folder, '.build', 'good.pdf'),
    });
    expect(progress.map(({ phase }) => phase)).toEqual(['compiling', 'downloading', 'compiling']);
    // The stand-in writes its arguments into the log.
    for (const flag of ['--untrusted', '--synctex', '--keep-logs']) {
      expect(result.log).toContain(flag);
    }
  });

  it('uses only stored packages when the server cannot be reached', async () => {
    const result = await compileDocument(fake, { texFile: createDocument('offline') });
    expect(result).toMatchObject({
      success: false,
      offline: true,
      notDownloaded: ['tikz-cd.sty'],
    });
    expect(result.diagnostics[0]?.title).toContain('not downloaded yet, and you are offline');
    expect(result.durationMs).toBeLessThan(30_000);
  });

  it('explains that the very first compile needs the internet', async () => {
    const result = await compileDocument(fake, { texFile: createDocument('first-use') });
    expect(result.offline).toBe(true);
    expect(result.diagnostics[0]?.title).toContain('needs the internet for its first compile');
  });

  it('does not reuse the log of an earlier compile', async () => {
    const texFile = createDocument('first-use');
    fs.writeFileSync(path.join(folder, '.build', 'first-use.log'), '! Old error.\nl.1 x\n  y\n');
    expect((await fake.compile({ texFile })).log).toBe('');
  });

  it('can be stopped', async () => {
    const stop = new AbortController();
    const compile = fake.compile({ texFile: createDocument('slow'), signal: stop.signal });
    setTimeout(() => stop.abort(), 200);
    expect(await compile).toMatchObject({ success: false, problem: 'The compile was stopped.' });
  });

  it('ends the program when it is stopped, and knows the file it was reading', async () => {
    const texFile = createDocument('endless');
    createDocument('part');
    const stop = new AbortController();
    const compile = fake.compile({ texFile, signal: stop.signal });
    const pidFile = path.join(folder, '.build', 'endless.pid');
    await vi.waitFor(() => expect(fs.existsSync(pidFile)).toBe(true), 10_000);
    const pid = Number(fs.readFileSync(pidFile, 'utf8'));
    stop.abort();
    const result = await compile;
    expect(result.readingFile).toBe(path.join(folder, 'part.tex'));
    // Signal 0 only asks whether the program exists.
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), 5000);
  });

  it('keeps only a part of endless output', async () => {
    const result = await compileDocument(fake, {
      texFile: createDocument('flood'),
      timeLimitMs: 1500,
    });
    expect(result.output.length).toBeLessThan(1_100_000);
    expect(result.output).toContain('[...]');
    expect(result.stopped).toEqual({ limitMs: 1500 });
  });

  it('reports a missing program instead of crashing', async () => {
    const adapter = new TectonicAdapter(path.join(folder, 'not-there'));
    const result = await adapter.compile({ texFile: createDocument('good') });
    expect(result.success).toBe(false);
    expect(result.problem).toContain('could not start');
  });
});

const vendor = path.join(import.meta.dirname, '../../../vendor/tectonic');
const executable = tectonicExecutablePath(vendor, process.platform, process.arch);

describe.skipIf(!fs.existsSync(executable))('the real Tectonic', () => {
  const tectonic = new TectonicAdapter(executable);
  let texFile: string;
  beforeAll(() => {
    texFile = createDocument(
      'my document',
      '\\documentclass{article}\n\\begin{document}\nå \\emphh{x}\n\\end{document}\n',
    );
  });

  // The first compile on a computer downloads packages, which takes about a minute.
  it('finds an error, and makes a PDF after the fix', { timeout: 300_000 }, async () => {
    const broken = await compileDocument(tectonic, { texFile });
    expect(broken.diagnostics).toMatchObject([{ file: texFile, line: 3 }]);

    const { fix } = broken.diagnostics[0]!;
    fs.writeFileSync(texFile, fs.readFileSync(texFile, 'utf8').replace(fix!.find, fix!.replace));
    const fixed = await compileDocument(tectonic, { texFile });
    expect(fixed).toMatchObject({ success: true, diagnostics: [] });
    expect(fs.existsSync(fixed.pdfPath)).toBe(true);

    // A command that uses itself, in an included file.
    createDocument('endless part', 'Text.\n\n\\newcommand{\\x}{\\x}\\x\n');
    const endless = createDocument(
      'endless document',
      '\\documentclass{article}\n\\begin{document}\n\\input{"endless part"}\n\\end{document}\n',
    );
    const stopped = await compileDocument(tectonic, { texFile: endless, timeLimitMs: 4000 });
    expect(stopped).toMatchObject({ success: false, stopped: { limitMs: 4000 } });
    expect(stopped.diagnostics).toMatchObject([
      {
        file: path.join(folder, 'endless part.tex'),
        title: 'Reda stopped the compile after 4 seconds',
      },
    ]);
  });
});
