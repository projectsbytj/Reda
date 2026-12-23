/**
 * Finds the main document to compile.
 *
 * Long documents are split into files that are included with \input or \include. Such a
 * part cannot be compiled alone, so while it is being edited, the main document must be
 * compiled instead.
 */

import fs from 'node:fs';
import path from 'node:path';

/** Returns a file's text, or null if it cannot be read. */
type ReadFile = (file: string) => string | null;

/** Returns a file's text, or null if it cannot be read. */
export function readOrNull(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** True when the text is a complete document and not just a part of one. */
export function isMainDocument(text: string): boolean {
  // Only at the start of a line, so a commented-out \documentclass does not count.
  return /^[ \t]*\\documentclass\b/m.test(text);
}

/**
 * Returns the full path of the document to compile for an open file.
 *
 * @param file Full path of the open file.
 * @param projectFiles Full paths of all files in the project.
 * @param read Reads a file.
 * @returns The main document, or null when none could be found.
 */
export function findRootDocument(
  file: string,
  projectFiles: readonly string[],
  read: ReadFile,
): string | null {
  const text = read(file) ?? '';
  if (isMainDocument(text)) return file;

  // TeXstudio, Overleaf and others use this comment to name the main document.
  const comment = /^%\s*!TEX\s+root\s*=\s*(.+?)\s*$/im.exec(text);
  if (comment?.[1]) {
    const named = path.resolve(path.dirname(file), comment[1]);
    if (projectFiles.includes(named)) return named;
  }

  const mainDocuments = projectFiles.filter(
    (candidate) =>
      path.extname(candidate).toLowerCase() === '.tex' && isMainDocument(read(candidate) ?? ''),
  );
  const includer = mainDocuments.find((main) => includesFile(main, file, read));
  if (includer) return includer;
  // A .bib or .sty file is not found through \input, but with a single main document in
  // the project there is no doubt.
  return mainDocuments.length === 1 ? mainDocuments[0]! : null;
}

/**
 * Chooses the file to show when a folder is opened: main.tex if it is a main document,
 * otherwise the first main document, otherwise the first file.
 */
export function chooseStartFile(projectFiles: readonly string[], read: ReadFile): string | null {
  const mainDocuments = projectFiles.filter((file) => isMainDocument(read(file) ?? ''));
  return (
    mainDocuments.find((file) => path.basename(file).toLowerCase() === 'main.tex') ??
    mainDocuments[0] ??
    projectFiles[0] ??
    null
  );
}

/** True when `main` includes `file`, directly or through other files. */
const includesFile = (main: string, file: string, read: ReadFile) =>
  documentFiles(main, read).includes(file);

/** Lists the files of a document as full paths: the main document and all it includes. */
export function documentFiles(main: string, read: ReadFile): string[] {
  // LaTeX looks up every path from the main document's folder, also in included files.
  const folder = path.dirname(main);
  const visited = new Set<string>();
  const waiting = [main];
  while (waiting.length > 0) {
    const current = waiting.pop()!;
    if (visited.has(current)) continue; // files that include each other would loop forever
    visited.add(current);
    waiting.push(...includedFiles(read(current) ?? '', folder));
  }
  return [...visited];
}

/** Lists the files that a text includes, as full paths. */
function includedFiles(text: string, folder: string): string[] {
  const withoutComments = text.replace(/(?<!\\)%.*$/gm, '');
  const includes = withoutComments.matchAll(/\\(?:input|include|subfile)\s*\{([^}]+)\}/g);
  return [...includes].map((match) => {
    const name = match[1]!.trim();
    return path.resolve(folder, path.extname(name) === '' ? `${name}.tex` : name);
  });
}
