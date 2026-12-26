/**
 * Replaces one exact piece of text in a file: how an AI assistant edits a document.
 *
 * The old text must match exactly once. An assistant that remembers the file wrongly, or
 * read it before the user changed it, then gets an error instead of damaging the document.
 */

import fs from 'node:fs/promises';
import { readNotes } from '../latex/noteFormat.ts';
import type { Range } from '../latex/scanLatex.ts';
import { encodeText, ProjectFileError, readTextFile, resolveInside } from './projectFiles.ts';

/** Lines of the new text in the file, counted from 1. */
export interface ReplacedLines {
  firstLine: number;
  lastLine: number;
}

/**
 * Replaces `oldText` with `newText` in a project file, keeping its line endings.
 *
 * @param onEdit Called before the file is written, with the text before the edit.
 */
export async function replaceText(
  root: string,
  file: string,
  oldText: string,
  newText: string,
  onEdit?: (text: string, edit: Range & { insert: string }) => Promise<void>,
): Promise<ReplacedLines> {
  const fullPath = await resolveInside(root, file);
  const { text, format } = await readTextFile(fullPath);
  const find = oldText.replaceAll('\r\n', '\n');
  const replacement = newText.replaceAll('\r\n', '\n');

  if (find === '') throw new ProjectFileError('The text to replace is empty. Nothing was changed.');
  const places: number[] = [];
  for (let at = text.indexOf(find); at !== -1; at = text.indexOf(find, at + 1)) places.push(at);
  // A note repeats the words that it is about, and those of the text itself are meant.
  const notes = places.length > 1 ? readNotes(text) : [];
  const outside = places.filter(
    (at) => !notes.some((note) => note.from <= at && at + find.length <= note.to + 1),
  );
  const start = outside[0] ?? places[0];
  if (start === undefined) {
    throw new ProjectFileError(
      `The text to replace was not found in ${file}. It must match exactly, including spaces and line breaks; the file may have changed since it was read. Nothing was changed.`,
    );
  }
  if ((outside.length || places.length) > 1) {
    throw new ProjectFileError(
      `The text to replace appears more than once in ${file}. Include more of the text around it. Nothing was changed.`,
    );
  }

  await onEdit?.(text, { from: start, to: start + find.length, insert: replacement });
  const changed = text.slice(0, start) + replacement + text.slice(start + find.length);
  await fs.writeFile(fullPath, encodeText(changed, format), 'utf8');
  const firstLine = text.slice(0, start).split('\n').length;
  return { firstLine, lastLine: firstLine + replacement.split('\n').length - 1 };
}
