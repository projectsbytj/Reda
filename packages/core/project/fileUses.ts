/**
 * Finds the lines of a project that name one of its files, such as \input{chapters/beams}.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { findFileLinks, type FileLink, type FileUse, type FileUses } from '../latex/fileLinks.ts';
import { readExact, type ExactText } from './changeFiles.ts';
import { relativeToProject } from './compileProjectFile.ts';
import { isInside, isTextFile, listProjectFiles, ProjectFileError } from './projectFiles.ts';
import { documentFiles, isMainDocument, readOrNull } from './rootDocument.ts';

/** A file with links to the one that was asked for. */
export interface LinkingFile {
  /** Full path. */
  file: string;
  links: FileLink[];
  /** Null if it is not UTF-8, so that Reda must not change it. */
  content: ExactText | null;
}

/** Windows and macOS do not tell "Beams.tex" and "beams.tex" apart. */
const IGNORES_CASE = process.platform === 'win32' || process.platform === 'darwin';
const comparable = (file: string) => (IGNORES_CASE ? file.toLowerCase() : file);

/**
 * Returns the full path of a file that is about to be renamed, copied or deleted.
 *
 * A link is refused: what it points to can be outside the project, or in use under its own name.
 */
export async function resolveOwnFile(root: string, file: string): Promise<string> {
  const realRoot = await fs.realpath(root);
  const target = path.resolve(realRoot, file);
  if (!isInside(realRoot, target) || target === realRoot) {
    throw new ProjectFileError(`${file} is outside the project folder.`);
  }
  const stats = await fs.lstat(target).catch(() => null);
  if (!stats) throw new ProjectFileError(`${file} does not exist anymore.`);
  const real = await fs.realpath(target);
  if (!stats.isFile() || comparable(real) !== comparable(target)) {
    throw new ProjectFileError(`${file} is a link and not a normal file, so Reda leaves it alone.`);
  }
  if (!isTextFile(target)) throw new ProjectFileError(`${file} is not a LaTeX file.`);
  return real;
}

/**
 * Finds the files with links to another one.
 *
 * @param realRoot Project folder, without links in its path.
 * @param target Full path of the file.
 */
export async function findLinks(realRoot: string, target: string): Promise<LinkingFile[]> {
  const files = (await listProjectFiles(realRoot)).map((file) => path.join(realRoot, file));
  const texts = new Map<string, string | null>();
  // A document can name any file of the computer. Only those of the project are read.
  const read = (file: string) => {
    if (!isInside(realRoot, file)) return null;
    if (!texts.has(file)) texts.set(file, readOrNull(file));
    return texts.get(file)!;
  };

  // LaTeX looks up every name from the folder of the main document, also in included files.
  const folders = new Map<string, Set<string>>();
  const mains = files.filter((file) => /\.tex$/i.test(file) && isMainDocument(read(file) ?? ''));
  for (const main of mains) {
    for (const part of documentFiles(main, read)) {
      folders.set(part, (folders.get(part) ?? new Set()).add(path.dirname(main)));
    }
  }
  const wanted = comparable(target);
  const found: LinkingFile[] = [];
  for (const file of files) {
    if (/\.bib$/i.test(file)) continue;
    const text = read(file);
    if (text === null) continue;
    const own = path.dirname(file);
    // For a file that no document includes, such as a style, any of them can be meant.
    const starts = folders.get(file) ?? new Set([...mains.map((main) => path.dirname(main)), own]);
    const leadsThere = (link: FileLink) =>
      (link.isFromFile ? [own] : [...starts]).some((start) =>
        link.candidates.some((name) => comparable(path.resolve(start, name)) === wanted),
      );
    // Most files have no link to it, and need no second look.
    if (!findFileLinks(text.replace(/^\uFEFF/, '')).some(leadsThere)) continue;
    const content = await readExact(file).catch((error: unknown) => {
      if (error instanceof ProjectFileError) return null;
      throw error;
    });
    const links = findFileLinks(content?.text ?? text).filter(leadsThere);
    found.push({ file, links, content });
  }
  return found;
}

/** Lists the lines of some links, for the user. */
export function usesOf(realRoot: string, linking: readonly LinkingFile[]): FileUse[] {
  return linking.flatMap(({ file, links, content }) => {
    const text = content?.text ?? readOrNull(file) ?? '';
    const lines = new Set(links.map(({ from }) => text.slice(0, from).split('\n').length));
    return [...lines].map((line) => ({
      file: relativeToProject(realRoot, file),
      line,
      text: text.split('\n')[line - 1]!.trim(),
      canChange: content !== null,
    }));
  });
}

/**
 * Says what the user should know before a file is renamed or deleted.
 *
 * @param file Relative to the project folder.
 */
export async function findFileUses(root: string, file: string): Promise<FileUses> {
  const realRoot = await fs.realpath(root);
  const target = await resolveOwnFile(realRoot, file);
  const linking = await findLinks(realRoot, target);
  return { uses: usesOf(realRoot, linking), isMain: isMainDocument(readOrNull(target) ?? '') };
}
