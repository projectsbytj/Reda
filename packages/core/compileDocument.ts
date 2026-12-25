/**
 * Compiles a document and explains the result: the one function that both the app and the
 * MCP server call, so they always report the same problems. It also stops a compile that takes
 * too long, so no caller can forget the limit.
 */

import fs from 'node:fs';
import path from 'node:path';
import { CompileClock, DEFAULT_COMPILE_LIMIT_MS, describeLimit } from './compiler/compileLimit.ts';
import type { CompilerAdapter, CompileRequest, CompileResult } from './compiler/compilerAdapter.ts';
import type { Diagnostic } from './diagnostics/diagnostic.ts';
import { parseLatexLog } from './diagnostics/latexLog.ts';
import { explainLog } from './explain/explain.ts';
import { findSourceFile } from './project/findSourceFile.ts';

/** How much of the output is shown for a compile that was stopped. */
const SHOWN_OUTPUT = 2000;

/** One compile of a document. */
export interface DocumentRequest extends CompileRequest {
  /** Stops the compile this long after the last download; see compiler/compileLimit.ts. */
  timeLimitMs?: number;
}

/** Why a compile was stopped: someone aborted its signal, or it took too long. */
export type StopReason = 'request' | { limitMs: number };

/** A compile result together with its explained problems. */
export interface CompiledDocument extends CompileResult {
  diagnostics: Diagnostic[];
  /** Set when the compile was stopped before its end. */
  stopped?: StopReason;
}

/** Compiles one main document and explains every problem in it. */
export async function compileDocument(
  compiler: CompilerAdapter,
  { timeLimitMs: limitMs = DEFAULT_COMPILE_LIMIT_MS, ...request }: DocumentRequest,
): Promise<CompiledDocument> {
  const limit = new AbortController();
  let isSlow = false;
  const clock = new CompileClock(
    limitMs,
    () => {
      isSlow = true;
      request.onProgress?.({ phase: 'still-compiling' });
    },
    () => limit.abort(),
  );
  try {
    const result = await compiler.compile({
      ...request,
      signal: request.signal ? AbortSignal.any([request.signal, limit.signal]) : limit.signal,
      onProgress: (progress) => {
        if (progress.phase === 'downloading') {
          isSlow = false;
          clock.restart();
        }
        // LaTeX often runs twice. The second start must not hide that it takes long.
        if (!isSlow) request.onProgress?.(progress);
      },
    });
    // It can also have ended by itself at the last moment.
    const isStopped = !result.success && (request.signal?.aborted || limit.signal.aborted);
    const stopped: StopReason | null = !isStopped
      ? null
      : request.signal?.aborted
        ? 'request'
        : { limitMs };
    const explained = { ...result, ...(stopped && { stopped }) };
    return { ...explained, diagnostics: diagnose(explained, request.texFile) };
  } finally {
    clock.stop();
  }
}

/** Lists the explained problems of a compile. */
export function diagnose(
  result: Pick<CompileResult, 'success' | 'log' | 'output' | 'notDownloaded' | 'problem'> &
    Pick<CompiledDocument, 'stopped' | 'readingFile'>,
  rootFile: string,
): Diagnostic[] {
  const folder = path.dirname(rootFile);
  const resolveFile = (name: string) => findSourceFile(folder, name);
  const diagnostics = explainLog(
    parseLatexLog(result.log, (name) => resolveFile(name) !== null),
    { rootFile, resolveFile, readSource, notDownloaded: result.notDownloaded },
  );

  if (result.stopped) {
    diagnostics.unshift(explainStop(result.stopped, result, rootFile));
    return diagnostics;
  }
  // A failed compile must always show a reason, even when the log does not contain one.
  if (!result.success && !diagnostics.some(({ severity }) => severity === 'error')) {
    diagnostics.unshift({
      file: rootFile,
      line: null,
      severity: 'error',
      raw: result.output.trim() || (result.problem ?? ''),
      title: result.problem ?? firstErrorLine(result.output) ?? 'The compiler stopped unexpectedly',
      ...(result.problem && { explanation: 'This is not a mistake in your document.' }),
    });
  }
  return diagnostics;
}

/** Explains why there is no new PDF after a compile was stopped. */
function explainStop(
  stopped: StopReason,
  { readingFile, output }: Pick<CompileResult, 'readingFile' | 'output'>,
  rootFile: string,
): Diagnostic {
  const isRequest = stopped === 'request';
  const name = readingFile && path.relative(path.dirname(rootFile), readingFile);
  const sentences = [
    ...(name ? [`LaTeX was reading \`${name.split(path.sep).join('/')}\` at that moment.`] : []),
    'If it never ends, look at your last changes. A command that uses itself, such as `\\newcommand{\\x}{\\x}`, runs forever.',
    ...(isRequest
      ? []
      : ['If the document is only very long, choose a longer limit in the settings of Reda.']),
  ];
  return {
    file: readingFile ?? rootFile,
    line: null,
    severity: 'error',
    raw: output.slice(-SHOWN_OUTPUT).trim(),
    title: isRequest
      ? 'You stopped the compile'
      : `Reda stopped the compile after ${describeLimit(stopped.limitMs)}`,
    explanation: sentences.join(' '),
  };
}

/** Returns a file's text, or null if it cannot be read. */
function readSource(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Takes the first specific error that Tectonic printed, for problems outside the log. */
function firstErrorLine(output: string): string | undefined {
  return /^error: (?!something bad happened|the XeTeX engine)(.+)$/m.exec(output)?.[1]?.trim();
}
