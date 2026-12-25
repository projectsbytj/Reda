/**
 * Finds the main document to compile.
 *
 * Long documents are split into files that are included with \input or \include. Such a
 * part cannot be compiled alone, so while it is being edited, the main document must be
 * compiled instead.
 */

import fs from 'node:fs';
import path from 'node:path';
import { listProjectFiles, resolveInside } from './projectFiles.ts';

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
 * Moves the copies that "Duplicate" makes to the end. "main-copy.tex" includes the same files as
 * "main.tex", and without this it would become their main document.
 */
function originalsFirst(files: readonly string[]): string[] {
  const isCopy = (file: string) => {
    const name = path.basename(file).replace(/-copy(?:-\d+)?(?=\.[^.]*$)/, '');
    return name !== path.basename(file) && files.includes(path.join(path.dirname(file), name));
  };
  return [...files.filter((file) => !isCopy(file)), ...files.filter(isCopy)];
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
    const found = [named, `${named}.tex`].find((candidate) => projectFiles.includes(candidate));
    if (found) return found;
  }

  const mainDocuments = originalsFirst(
    projectFiles.filter(
      (candidate) =>
        path.extname(candidate).toLowerCase() === '.tex' && isMainDocument(read(candidate) ?? ''),
    ),
  );
  const includer = mainDocuments.find((main) => includesFile(main, file, read));
  if (includer) return includer;
  // A .bib or .sty file is not found through \input, but with a single main document in
  // the project there is no doubt.
  return mainDocuments.length === 1 ? mainDocuments[0]! : null;
}

/**
 * Returns the full path of the main document that a file belongs to, or of the file itself
 * if there is none. Throws if the file is not a LaTeX file of the project.
 *
 * @param realRoot Project folder, without links in its path.
 * @param file Relative to the project folder.
 */
export async function mainDocumentOf(realRoot: string, file: string): Promise<string> {
  const document = await resolveInside(realRoot, file);
  const files = (await listProjectFiles(realRoot)).map((entry) => path.join(realRoot, entry));
  return findRootDocument(document, files, readOrNull) ?? document;
}

/**
 * Chooses the file to show when a folder is opened: main.tex if it is a main document,
 * otherwise the first main document, otherwise the first file.
 */
export function chooseStartFile(projectFiles: readonly string[], read: ReadFile): string | null {
  const mainDocuments = originalsFirst(
    projectFiles.filter((file) => isMainDocument(read(file) ?? '')),
  );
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
  return [...includes].flatMap((match) => {
    const name = match[1]!.trim();
    const ending = path.extname(name).toLowerCase();
    // LaTeX adds the ending to "part-1.2" too.
    const names =
      ending === '' ? [`${name}.tex`] : ending === '.tex' ? [name] : [name, `${name}.tex`];
    return names.map((candidate) => path.resolve(folder, candidate));
  });
}
