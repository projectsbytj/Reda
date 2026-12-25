/**
 * Compiles a document and explains the result: the one function that both the app and the
 * MCP server call, so they always report the same problems.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { CompilerAdapter, CompileRequest, CompileResult } from './compiler/compilerAdapter.ts';
import type { Diagnostic } from './diagnostics/diagnostic.ts';
import { parseLatexLog } from './diagnostics/latexLog.ts';
import { explainLog } from './explain/explain.ts';
import { activeSources } from './latex/versions.ts';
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
  const diagnostics = explainLog(
    parseLatexLog(result.log, (name) => resolveFile(name) !== null),
    {
      rootFile,
      resolveFile,
      readSource,
      sources: readSources(rootFile),
      notDownloaded: result.notDownloaded,
    },
  );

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

/** Finds the user's file for a name in the log, which may lack its .tex ending. */
function findSourceFile(folder: string, name: string): string | null {
  for (const candidate of [name, `${name}.tex`]) {
    const file = path.resolve(folder, candidate);
    if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
  }
  return null;
}

/** Reads the main document and all files that it includes, without the text of other versions. */
function readSources(rootFile: string): { file: string; text: string }[] {
  const sources = documentFiles(rootFile, readSource).flatMap((file) => {
    const text = readSource(file);
    return text === null ? [] : [{ file, text }];
  });
  return activeSources(sources, rootFile);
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
