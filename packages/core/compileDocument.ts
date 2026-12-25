/**
 * Compiles a document and explains the result: the one function that both the app and the
 * MCP server call, so they always report the same problems.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { CompilerAdapter, CompileRequest, CompileResult } from './compiler/compilerAdapter.ts';
import type { Diagnostic } from './diagnostics/diagnostic.ts';
import { parseLatexLog, type LogEntry } from './diagnostics/latexLog.ts';
import { findEmptyLists } from './explain/emptyLists.ts';
import { explainLog } from './explain/explain.ts';
import type { SourceFile } from './explain/fixes.ts';
import { documentFiles } from './project/rootDocument.ts';

/** A compile result together with its explained problems. */
export interface CompiledDocument extends CompileResult {
  diagnostics: Diagnostic[];
}

/** Compiles one main document and explains every problem in it. */
export async function compileDocument(
  compiler: CompilerAdapter,
  request: CompileRequest,
): Promise<CompiledDocument> {
  const result = await compiler.compile(request);
  return { ...result, diagnostics: diagnose(result, request.texFile) };
}

/** Lists the explained problems of a compile. */
export function diagnose(
  result: Pick<CompileResult, 'success' | 'log' | 'output' | 'notDownloaded' | 'problem'>,
  rootFile: string,
): Diagnostic[] {
  const folder = path.dirname(rootFile);
  const resolveFile = (name: string) => findSourceFile(folder, name);
  const entries = parseLatexLog(result.log, (name) => resolveFile(name) !== null);
  const missingBiber = result.success ? null : findMissingBiber(result.output);
  if (missingBiber) entries.unshift(missingBiber);
  const sources = readSources(rootFile);
  const explained = explainLog(entries, {
    rootFile,
    resolveFile,
    readSource,
    sources,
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
  ];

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

/**
 * Recognises that Tectonic could not start Biber.
 *
 * Tectonic only prints "No such file or directory", without a name, and the log of LaTeX has
 * no error at all. So the message counts only if starting Biber was the last thing it did.
 */
function findMissingBiber(output: string): LogEntry | null {
  const lines = output.split(/\r?\n/).filter((line) => !line.startsWith('note: downloading'));
  const start = lines.findLastIndex((line) => line.startsWith('note: Running '));
  if (!/^note: Running external tool biber\b/.test(lines[start] ?? '')) return null;
  // Windows has other words for it.
  const error = lines.slice(start).find((line) => line.startsWith('error:'));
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

/** Finds the user's file for a name in the log, which may lack its .tex ending. */
function findSourceFile(folder: string, name: string): string | null {
  for (const candidate of [name, `${name}.tex`]) {
    const file = path.resolve(folder, candidate);
    if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
  }
  return null;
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
