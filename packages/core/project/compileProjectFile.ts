/**
 * Compiles the document that a project file belongs to.
 *
 * The app and the MCP server both use this, so they choose the same main document and
 * report the same problems.
 */

import fs from 'node:fs';
import path from 'node:path';
import { compileDocument, type CompiledDocument } from '../compileDocument.ts';
import type { CompilerAdapter, CompileRequest } from '../compiler/compilerAdapter.ts';
import { listProjectFiles, ProjectFileError, resolveInside } from './projectFiles.ts';
import { chooseStartFile, findRootDocument, isMainDocument } from './rootDocument.ts';

/** A compile whose file names are relative to the project folder. */
export interface ProjectCompile extends CompiledDocument {
  /** The main document that was compiled; it can differ from the requested file. */
  rootFile: string;
}

/** Returns a file's text, or null if it cannot be read. */
function readOrNull(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Turns a full path into one relative to the project, with "/" on every system. */
export function relativeToProject(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

/** Lists the project's LaTeX files and says which ones are complete documents. */
export async function listDocuments(
  root: string,
): Promise<{ files: string[]; mainDocuments: string[]; startFile: string | null }> {
  const files = await listProjectFiles(root);
  const fullPaths = files.map((file) => path.join(root, file));
  const start = chooseStartFile(fullPaths, readOrNull);
  return {
    files,
    mainDocuments: files.filter(
      (file, index) => file.endsWith('.tex') && isMainDocument(readOrNull(fullPaths[index]!) ?? ''),
    ),
    startFile: start && relativeToProject(root, start),
  };
}

/**
 * Compiles the main document of a project file.
 *
 * @param root Project folder, with links already followed.
 * @param file Path relative to the project folder.
 */
export async function compileProjectFile(
  compiler: CompilerAdapter,
  root: string,
  file: string,
  options: Omit<CompileRequest, 'texFile'> = {},
): Promise<ProjectCompile> {
  const fullPath = await resolveInside(root, file);
  const files = await listProjectFiles(root);
  const rootFile = findRootDocument(
    fullPath,
    files.map((name) => path.join(root, name)),
    readOrNull,
  );
  if (!rootFile) {
    throw new ProjectFileError(
      `${file} is only part of a document, and Reda cannot tell which one. Add this as its first line, with the right name: % !TEX root = main.tex`,
    );
  }

  const result = await compileDocument(compiler, { ...options, texFile: rootFile });
  return {
    ...result,
    rootFile: relativeToProject(root, rootFile),
    diagnostics: result.diagnostics.map((diagnostic) => ({
      ...diagnostic,
      file: path.isAbsolute(diagnostic.file)
        ? relativeToProject(root, diagnostic.file)
        : diagnostic.file,
    })),
  };
}
