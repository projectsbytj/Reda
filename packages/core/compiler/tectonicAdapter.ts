/**
 * Runs the bundled Tectonic program: the first CompilerAdapter.
 *
 * Output goes into a hidden .build folder next to the document, so the user's folder only
 * holds the user's files. How Tectonic behaves was measured; see docs/FINDINGS.md.
 */

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  CompileProgress,
  CompilerAdapter,
  CompileRequest,
  CompileResult,
} from './compilerAdapter.ts';

/** Name of the hidden output folder. */
export const BUILD_FOLDER = '.build';
/** Output folder for AI assistants, which may compile at the same moment as the app. */
export const AI_BUILD_FOLDER = '.build/ai';

/** What one line of Tectonic's output means to us. */
export type TectonicLine =
  | { kind: 'progress'; progress: CompileProgress }
  | { kind: 'download-failed'; file: string }
  | { kind: 'other' };

/**
 * Recognises the lines of Tectonic's output that matter while it is still running.
 *
 * A failed download is only reported after Tectonic's third and last attempt, so one lost
 * network packet does not count as being offline.
 */
export function readTectonicLine(line: string): TectonicLine {
  const download = /^note: downloading (.+)$/.exec(line);
  if (download?.[1]) {
    return { kind: 'progress', progress: { phase: 'downloading', file: download[1] } };
  }
  if (/^note: (Running|Rerunning|Writing)/.test(line)) {
    return { kind: 'progress', progress: { phase: 'compiling' } };
  }
  const failure = /^warning: failure fetching "(.+)" from network \((\d+)\/(\d+)\)/.exec(line);
  if (failure?.[1] && failure[2] === failure[3]) {
    return { kind: 'download-failed', file: failure[1] };
  }
  return { kind: 'other' };
}

/** The result of starting the program once. */
interface Run {
  exitCode: number | null;
  output: string;
  failedDownloads: string[];
  startError?: string;
}

/** Compiles documents with a Tectonic executable. */
export class TectonicAdapter implements CompilerAdapter {
  readonly name = 'Tectonic';
  readonly #executable: string;
  readonly #prefixArgs: string[];

  /**
   * @param executable Full path of the Tectonic program.
   * @param prefixArgs Extra arguments placed first. Only tests use this, to run a
   *   stand-in script with Node.js instead of the real compiler.
   */
  constructor(executable: string, prefixArgs: string[] = []) {
    this.#executable = executable;
    this.#prefixArgs = prefixArgs;
  }

  async compile(request: CompileRequest): Promise<CompileResult> {
    const started = performance.now();
    const folder = path.dirname(request.texFile);
    const baseName = path.basename(request.texFile, path.extname(request.texFile));
    const buildFolder = path.join(folder, request.outputFolder ?? BUILD_FOLDER);
    const logPath = path.join(buildFolder, `${baseName}.log`);

    // Tectonic does not create the output folder itself. Removing the old log makes sure
    // that a crash is never explained with the errors of an earlier compile.
    await createHiddenFolder(buildFolder);
    await fs.rm(logPath, { force: true });

    let run = await this.#run(request, buildFolder, false);
    const notDownloaded = run.failedDownloads;
    const offline = notDownloaded.length > 0 || isFirstUseOffline(run.output);
    if (notDownloaded.length > 0 && !request.signal?.aborted) {
      // Without internet every missing file costs several slow attempts. Compiling again
      // with only the stored packages gives the same answer at once.
      run = await this.#run(request, buildFolder, true);
    }

    const log = await fs.readFile(logPath, 'utf8').catch(() => '');
    const problem = describeProblem(run, request.signal?.aborted ?? false);
    return {
      success: run.exitCode === 0,
      pdfPath: path.join(buildFolder, `${baseName}.pdf`),
      log,
      output: run.output,
      exitCode: run.exitCode,
      durationMs: performance.now() - started,
      offline,
      notDownloaded,
      ...(problem && { problem }),
    };
  }

  /** Starts Tectonic once and collects what it prints. */
  #run(request: CompileRequest, buildFolder: string, onlyCached: boolean): Promise<Run> {
    const args = [
      ...this.#prefixArgs,
      '-X',
      'compile',
      // Documents may come from other people; never let them start programs.
      '--untrusted',
      '--synctex',
      '--keep-logs',
      ...(onlyCached ? ['--only-cached'] : []),
      '--outdir',
      buildFolder,
      // "./" keeps a file name that starts with "-" from being read as an option.
      `./${path.basename(request.texFile)}`,
    ];

    return new Promise((resolve) => {
      // Arguments are passed as a list and no shell is involved, so spaces or special
      // characters in file names cannot turn into commands.
      const child = spawn(this.#executable, args, {
        cwd: path.dirname(request.texFile),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        ...(request.signal && { signal: request.signal }),
      });

      let output = '';
      let unfinishedLine = '';
      let startError: string | undefined;
      const failedDownloads: string[] = [];

      const readText = (text: string) => {
        output += text;
        // Text arrives in pieces that can end in the middle of a line, so the last
        // part waits until the rest of its line is there.
        const lines = (unfinishedLine + text).split(/\r?\n/);
        unfinishedLine = lines.pop() ?? '';
        for (const line of lines) {
          const meaning = readTectonicLine(line);
          if (meaning.kind === 'progress') {
            request.onProgress?.(meaning.progress);
          } else if (meaning.kind === 'download-failed') {
            failedDownloads.push(meaning.file);
            child.kill();
          }
        }
      };

      child.stdout.setEncoding('utf8').on('data', readText);
      child.stderr.setEncoding('utf8').on('data', readText);
      child.on('error', (error) => (startError = error.message));
      child.on('close', (exitCode) => {
        resolve({
          // A program that never started reports a negative number here; null is clearer.
          exitCode: startError ? null : exitCode,
          output,
          failedDownloads,
          ...(startError && { startError }),
        });
      });
    });
  }
}

/**
 * Creates a folder that file managers hide.
 *
 * On Linux the dot in its name is enough; Windows needs the "hidden" attribute as well.
 */
async function createHiddenFolder(folder: string): Promise<void> {
  const created = await fs.mkdir(folder, { recursive: true });
  if (!created || process.platform !== 'win32') return;
  const attrib = path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'attrib.exe');
  // "created" is the outermost new folder: hiding .build also hides .build/ai inside it.
  // Only cosmetic, so a failure is ignored.
  await new Promise<void>((resolve) => execFile(attrib, ['+h', created], () => resolve()));
}

/** True when Tectonic has never been online and therefore has no packages at all. */
function isFirstUseOffline(output: string): boolean {
  return output.includes("this bundle isn't cached");
}

/** Describes problems with the compiler itself, as opposed to mistakes in the document. */
function describeProblem(run: Run, aborted: boolean): string | undefined {
  if (aborted) return 'The compile was stopped.';
  if (run.startError) return `The Tectonic compiler could not start: ${run.startError}`;
  if (isFirstUseOffline(run.output)) {
    return 'Reda needs the internet for its first compile, to download the basic LaTeX files. Connect and try again.';
  }
  return undefined;
}
