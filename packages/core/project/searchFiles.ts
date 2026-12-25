/**
 * Finds a text in all files of a project, and replaces it everywhere.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  describePlaces,
  findText,
  type FoundFile,
  type FoundText,
  type TextSearch,
} from '../search/findText.ts';
import { CHANGED_MEANWHILE, changeFiles, readExact, type FileEdit } from './changeFiles.ts';
import { listProjectFiles, ProjectFileError, readTextFile } from './projectFiles.ts';

/** More places than this are counted, but not listed. */
const MAX_LISTED = 1000;

/**
 * Finds a text in all LaTeX files.
 *
 * @param open The file in the editor, whose text can be newer than the one on disk.
 */
export async function searchFiles(
  root: string,
  search: TextSearch,
  open: { file: string; text: string } | null = null,
): Promise<FoundText> {
  const found: FoundText = { files: [], count: 0, unreadable: [] };
  if (search.text === '') return found;
  let left = MAX_LISTED;
  for (const file of await listProjectFiles(root)) {
    let text: string;
    try {
      text = file === open?.file ? open.text : (await readTextFile(path.join(root, file))).text;
    } catch (error) {
      // Not UTF-8, or deleted a moment ago.
      if (error instanceof ProjectFileError) found.unreadable.push(file);
      continue;
    }
    const places = findText(text, search);
    if (places.length === 0) continue;
    const listed = places.slice(0, left);
    left -= listed.length;
    found.count += places.length;
    found.files.push({ file, count: places.length, places: describePlaces(text, listed) });
  }
  return found;
}

/**
 * Replaces a text in all LaTeX files. All other characters stay, also the line endings.
 *
 * @param seen The files and counts that the user has seen. If they are different now, for example
 *   because of another program, nothing is changed.
 * @param beforeChange Called when everything is checked, just before the first change.
 * @returns The files that were changed.
 */
export async function replaceInFiles(
  root: string,
  search: TextSearch,
  replacement: string,
  seen: readonly Pick<FoundFile, 'file' | 'count'>[],
  beforeChange?: () => Promise<void>,
): Promise<string[]> {
  if (/[\r\n]/.test(replacement)) throw new ProjectFileError('The new text must be on one line.');
  const realRoot = await fs.realpath(root);
  const edits: FileEdit[] = [];
  const counts: Pick<FoundFile, 'file' | 'count'>[] = [];
  for (const file of await listProjectFiles(realRoot)) {
    const fullPath = path.join(realRoot, file);
    const old = await readExact(fullPath).catch((error: unknown) => {
      if (error instanceof ProjectFileError) return null;
      throw error;
    });
    if (!old) continue;
    const places = findText(old.text, search);
    if (places.length === 0) continue;
    counts.push({ file, count: places.length });
    edits.push({
      file: fullPath,
      old,
      changes: places.map(({ from, to }) => ({ from, to, insert: replacement })),
    });
  }
  const idsOf = (files: typeof seen) =>
    JSON.stringify(files.map(({ file, count }) => [file, count]));
  if (idsOf(counts) !== idsOf(seen)) throw new ProjectFileError(CHANGED_MEANWHILE);
  if (edits.length === 0) return [];
  await beforeChange?.();
  await changeFiles(edits);
  return counts.map(({ file }) => file);
}
