/**
 * Runs the bundled Tectonic program: the first CompilerAdapter.
 *
 * Output goes into a hidden .build folder next to the document, so the user's folder only
 * holds the user's files. How Tectonic behaves was measured; see docs/FINDINGS.md.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type {
  CompileProgress,
  CompilerAdapter,
  CompileRequest,
  CompileResult,
} from './compilerAdapter.ts';
import { ReadingFile } from './readingFile.ts';
import { findSourceFile } from '../project/findSourceFile.ts';
import { createHiddenFolder } from '../project/hiddenFolder.ts';

/** Name of the hidden output folder. */
export const BUILD_FOLDER = '.build';
/** Output folder for AI assistants, which may compile at the same moment as the app. */
export const AI_BUILD_FOLDER = '.build/ai';

/** More output than this is shortened. An endless document can print hundreds of megabytes. */
const MAX_OUTPUT = 1_000_000;
/** How much of its beginning and of its end stays. */
const KEPT_OUTPUT = 200_000;

/** What one line of Tectonic's output means to us. */
export type TectonicLine =
  | { kind: 'progress'; progress: CompileProgress }
  | { kind: 'download-failed'; file: string }
  | { kind: 'other' };

/**
 * Recognises the lines of Tectonic's output that matter while it is still running.
 *
 * A failed download is only reported after Tectonic's third and last attempt, so one lost
 * network packet does not count as being offline. The attempts before it are still part of the
 * download.
 */
export function readTectonicLine(line: string): TectonicLine {
  // Without "^", because LaTeX's own line can be unfinished in front of it.
  const download = /note: downloading (.+)$/.exec(line);
  if (download?.[1]) {
    return { kind: 'progress', progress: { phase: 'downloading', file: download[1] } };
  }
  if (/^note: (Running|Rerunning|Writing)/.test(line)) {
    return { kind: 'progress', progress: { phase: 'compiling' } };
  }
  const failure = /^warning: failure fetching "(.+)" from network \((\d+)\/(\d+)\)/.exec(line);
  if (failure?.[1]) {
    return failure[2] === failure[3]
      ? { kind: 'download-failed', file: failure[1] }
      : { kind: 'progress', progress: { phase: 'downloading', file: failure[1] } };
  }
  return { kind: 'other' };
}

/** The result of starting the program once. */
interface Run {
  exitCode: number | null;
  output: string;
  failedDownloads: string[];
  startError?: string;
  readingFile: string | null;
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
    // LaTeX itself chooses this name for a text that has no file.
    const baseName =
      request.text === undefined
        ? path.basename(request.texFile, path.extname(request.texFile))
        : 'texput';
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
    const success = run.exitCode === 0;
    // It can also end by itself at the moment when it is stopped.
    const isStopped = !success && (request.signal?.aborted ?? false);
    const problem = describeProblem(run, isStopped);
    return {
      success,
      pdfPath: path.join(buildFolder, `${baseName}.pdf`),
      log,
      output: run.output,
      exitCode: run.exitCode,
      durationMs: performance.now() - started,
      offline,
      notDownloaded,
      ...(problem && { problem }),
      ...(isStopped && run.readingFile && { readingFile: run.readingFile }),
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
      // Shows what LaTeX prints while it runs. The log only exists after the end, so this is the
      // only way to know where a compile was when it was stopped.
      '--print',
      // For the .aux file with the numbers of all labels.
      '--keep-intermediates',
      ...(onlyCached ? ['--only-cached'] : []),
      '--outdir',
      buildFolder,
      // "./" keeps a file name that starts with "-" from being read as an option.
      request.text === undefined ? `./${path.basename(request.texFile)}` : '-',
    ];

    const folder = path.dirname(request.texFile);
    const reading = new ReadingFile((name) => findSourceFile(folder, name));

    return new Promise((resolve) => {
      // Arguments are passed as a list and no shell is involved, so spaces or special
      // characters in file names cannot turn into commands.
      const child = spawn(this.#executable, args, {
        cwd: folder,
        stdio: [request.text === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        windowsHide: true,
        // LaTeX has nothing to tidy up, and this one cannot be ignored. On Windows, every signal
        // ends the program at once.
        killSignal: 'SIGKILL',
        ...(request.signal && { signal: request.signal }),
      });

      let output = '';
      let startError: string | undefined;
      const failedDownloads: string[] = [];

      const addOutput = (text: string) => {
        output += text;
        if (output.length > MAX_OUTPUT) {
          output = `${output.slice(0, KEPT_OUTPUT)}\n[...]\n${output.slice(-KEPT_OUTPUT)}`;
        }
      };
      const readLine = (line: string) => {
        const meaning = readTectonicLine(line);
        if (meaning.kind === 'progress') {
          request.onProgress?.(meaning.progress);
        } else if (meaning.kind === 'download-failed') {
          failedDownloads.push(meaning.file);
          child.kill('SIGKILL');
        }
      };

      const printed = lineReader((line) => {
        reading.addLine(line);
        readLine(line);
      });
      const warned = lineReader(readLine);

      // The program can stop before it has read everything, which its exit code tells.
      child.stdin?.on('error', () => {});
      child.stdin?.end(request.text);
      readInTurns(child.stdout!, (text) => {
        addOutput(text);
        printed.add(text);
      });
      readInTurns(child.stderr!, (text) => {
        // LaTeX's line is often unfinished when an error appears, which needs a line of its own.
        addOutput(output === '' || output.endsWith('\n') ? text : `\n${text}`);
        warned.add(text);
      });
      child.on('error', (error) => (startError = error.message));
      child.on('exit', () => {
        if (!child.killed) return;
        // A program that Tectonic had started can keep these open. Nobody reads them anymore.
        child.stdout?.destroy();
        child.stderr?.destroy();
      });
      child.on('close', (exitCode) => {
        resolve({
          // A program that never started reports a negative number here; null is clearer.
          exitCode: startError ? null : exitCode,
          output,
          failedDownloads,
          readingFile: reading.current(printed.rest),
          ...(startError && { startError }),
        });
      });
    });
  }
}

/**
 * Reads what a program prints, and lets everything else in Reda happen in between.
 *
 * On Windows, Node.js goes on reading for as long as there is more to read. An endless document
 * can print faster than that. Then no timer and no click would ever get its turn, and the compile
 * could never be stopped. So each piece is followed by a pause until the others had theirs.
 */
function readInTurns(stream: Readable, onText: (text: string) => void): void {
  stream.setEncoding('utf8').on('data', (text: string) => {
    onText(text);
    stream.pause();
    setImmediate(() => stream.resume());
  });
}

/**
 * Splits text into lines. It arrives in pieces that can end in the middle of a line, so the last
 * part waits until the rest of its line is there.
 */
function lineReader(onLine: (line: string) => void) {
  let rest = '';
  return {
    add(text: string): void {
      const lines = (rest + text).split(/\r?\n/);
      rest = lines.pop() ?? '';
      for (const line of lines) onLine(line);
    },
    /** The beginning of a line that is not complete yet. */
    get rest() {
      return rest;
    },
  };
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
