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
import { parseLatexLog, type LogEntry } from './diagnostics/latexLog.ts';
import { findEmptyLists } from './explain/emptyLists.ts';
import { explainLog } from './explain/explain.ts';
import { explainListedCode, type ListedCode } from './explain/listedCode.ts';
import { lineAt, type SourceFile } from './explain/fixes.ts';
import { listedFiles } from './latex/codeListing.ts';
import { activeSources } from './latex/versions.ts';
import { decodeCode, MAX_CODE_BYTES } from './project/codeText.ts';
import { findSourceFile } from './project/findSourceFile.ts';
import { documentFiles } from './project/rootDocument.ts';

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
  const entries = parseLatexLog(result.log, (name) => resolveFile(name) !== null);
  const missingBiber = result.success ? null : findMissingBiber(result.output);
  if (missingBiber) entries.unshift(missingBiber);
  const sources = readSources(rootFile);
  const listedCode = readListedCode(activeSources(sources, rootFile), folder);
  const explained = explainLog(entries, {
    rootFile,
    resolveFile,
    readSource,
    sources,
    listedCode,
    notDownloaded: result.notDownloaded,
  });

  // An error stops LaTeX before the end, so then nothing is known about the lists.
  const emptyLists = result.success ? findEmptyLists(result.log, sources) : [];

  const diagnostics = [
    // The package glossaries-extra says the same in its own words.
    ...explained.filter(
      ({ title }) => emptyLists.length === 0 || !/^Glossary `.*' is missing/.test(title),
    ),
    ...emptyLists,
    ...(result.success ? explainListedCode(sources, listedCode) : []),
  ];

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

/**
 * Recognises that Tectonic could not start Biber.
 *
 * Tectonic only prints "No such file or directory", without a name, and the log of LaTeX has
 * no error at all. So the message counts only if starting Biber was the last thing it did.
 */
function findMissingBiber(output: string): LogEntry | null {
  const lines = output.split(/\r?\n/).filter((line) => !line.includes('note: downloading'));
  // Not only at the start of a line, because LaTeX's own line can be unfinished in front of it.
  const start = lines.findLastIndex((line) => line.includes('note: Running '));
  if (!/note: Running external tool biber\b/.test(lines[start] ?? '')) return null;
  // Errors arrive on a second channel, so they can be a little ahead of the notes. Windows has
  // other words for this one.
  const error = lines.find((line) => line.startsWith('error:'));
  if (!/\(os error 2\)|program not found/.test(error ?? '')) return null;
  return {
    severity: 'error',
    file: null,
    fileWasClosed: false,
    line: null,
    message: 'Biber could not be started',
    raw: lines.join('\n').trim(),
    before: '',
    after: '',
    macroBefore: '',
  };
}

/** Reads the files that the user wrote: the main document, all it includes, and own packages. */
function readSources(rootFile: string): SourceFile[] {
  const folder = path.dirname(rootFile);
  const files = new Set(documentFiles(rootFile, readSource));
  // Packages and classes in the folder of the document. A Set also visits what is added.
  for (const file of files) {
    const text = readSource(file)?.replace(/(?<!\\)%.*$/gm, '') ?? '';
    const loads =
      /\\(usepackage|RequirePackage|documentclass|LoadClass)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/g;
    for (const [, command, names] of text.matchAll(loads)) {
      const ending = /class$/i.test(command!) ? '.cls' : '.sty';
      for (const name of names!.split(',')) {
        const own = path.resolve(folder, `${name.trim()}${ending}`);
        if (fs.existsSync(own)) documentFiles(own, readSource).forEach((part) => files.add(part));
      }
    }
  }
  return [...files].flatMap((file) => {
    const text = readSource(file);
    return text === null ? [] : [{ file, text: text.replace(/\r\n?/g, '\n') }];
  });
}

/** Reads the files with program code that a document prints. A very large one is left out. */
function readListedCode(sources: readonly SourceFile[], folder: string): ListedCode[] {
  return sources.flatMap(({ file, text }) =>
    listedFiles(text).flatMap(({ from, command, path: name }) => {
      try {
        const target = path.resolve(folder, name);
        const stats = fs.statSync(target);
        if (!stats.isFile() || stats.size > MAX_CODE_BYTES) return [];
        const code = decodeCode(fs.readFileSync(target));
        if (!code) return [];
        const isUtf8 = code.encoding !== 'windows-1252';
        const line = lineAt(text, from);
        return [{ file, line, command, path: name, text: isUtf8 ? code.text : '', isUtf8 }];
      } catch {
        return []; // LaTeX itself tells that a file is missing.
      }
    }),
  );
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
