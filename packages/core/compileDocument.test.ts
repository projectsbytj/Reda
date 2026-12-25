/** Tests the time limit of a compile, with a fake clock and a stand-in for the compiler. */

import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { compileDocument } from './compileDocument.ts';
import type {
  CompileProgress,
  CompilerAdapter,
  CompileRequest,
} from './compiler/compilerAdapter.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const texFile = path.resolve('main.tex');

/** Starts a compile that only ends when it is stopped, and notes what it reports. */
function startEndless(options: Partial<CompileRequest & { timeLimitMs: number }> = {}) {
  const progress: string[] = [];
  let report: (step: CompileProgress) => void = () => {};
  const compiler: CompilerAdapter = {
    name: 'Stand-in',
    compile: async ({ signal, onProgress }) => {
      report = onProgress!;
      await new Promise((resolve) => signal!.addEventListener('abort', resolve));
      return {
        success: false,
        pdfPath: '',
        log: '',
        output: 'note: Running TeX ...\n(main.tex',
        exitCode: null,
        durationMs: 0,
        offline: false,
        notDownloaded: [],
        problem: 'The compile was stopped.',
      };
    },
  };
  const result = compileDocument(compiler, {
    texFile,
    onProgress: ({ phase }) => progress.push(phase),
    ...options,
  });
  return { result, progress, report: (step: CompileProgress) => report(step) };
}

it('stops after two minutes, and says that it takes long after 20 seconds', async () => {
  const { result, progress, report } = startEndless();
  report({ phase: 'compiling' });
  await vi.advanceTimersByTimeAsync(19_900);
  expect(progress).toEqual(['compiling']);
  await vi.advanceTimersByTimeAsync(200);
  // LaTeX starts a second time, which changes nothing.
  report({ phase: 'compiling' });
  expect(progress).toEqual(['compiling', 'still-compiling']);
  await vi.advanceTimersByTimeAsync(100_000);
  const { stopped, diagnostics } = await result;
  expect(stopped).toEqual({ limitMs: 120_000 });
  expect(diagnostics).toMatchObject([
    { file: texFile, line: null, title: 'Reda stopped the compile after 2 minutes' },
  ]);
  // The file is not certain, so there is nothing about it.
  expect(diagnostics[0]!.explanation).not.toContain('was reading');
  expect(diagnostics[0]!.explanation).toContain('longer limit');
});

it('does not count the time of downloads', async () => {
  const { result, progress, report } = startEndless({ timeLimitMs: 60_000 });
  const ended = vi.fn();
  void result.then(ended);
  for (let i = 0; i < 10; i++) {
    report({ phase: 'downloading', file: `${i}.sty` });
    await vi.advanceTimersByTimeAsync(9000);
  }
  expect(progress).not.toContain('still-compiling');
  await vi.advanceTimersByTimeAsync(2000);
  expect(progress.at(-1)).toBe('still-compiling');
  // A download later on starts the clock again.
  report({ phase: 'downloading', file: 'late.sty' });
  expect(progress.at(-1)).toBe('downloading');
  await vi.advanceTimersByTimeAsync(59_000);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2000);
  expect(ended).toHaveBeenCalledOnce();
});

it('says that the user stopped it', async () => {
  const stop = new AbortController();
  const { result } = startEndless({ signal: stop.signal });
  stop.abort();
  const { stopped, diagnostics } = await result;
  expect(stopped).toBe('request');
  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]!.title).toBe('You stopped the compile');
  expect(diagnostics[0]!.explanation).not.toContain('settings');
});
