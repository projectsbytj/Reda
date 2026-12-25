/**
 * Changes several files at once: all of them, or none if something goes wrong.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { applyTextChanges } from '../latex/fileLinks.ts';
import type { TextChange } from '../latex/visualEdits.ts';
import { decodeText, ProjectFileError } from './projectFiles.ts';

const BYTE_ORDER_MARK = '\uFEFF';

/** The message when a file is different from what the user has seen. */
export const CHANGED_MEANWHILE = 'The files have changed in the meantime. Look again and retry.';

/** A text exactly as it is stored, so that a change touches nothing else. */
export interface ExactText {
  /** With the line endings of the file, which can even be mixed. */
  text: string;
  hasByteOrderMark: boolean;
}

/** Changes in one file. */
export interface FileEdit {
  /** Full path. */
  file: string;
  /** What the file contains now. */
  old: ExactText;
  changes: readonly TextChange[];
}

/** Reads a text without changing its line endings. Throws if it is not UTF-8. */
export async function readExact(file: string): Promise<ExactText> {
  const bytes = await fs.readFile(file);
  // Only for its check and its message.
  const { format } = decodeText(bytes, path.basename(file));
  const text = bytes.toString('utf8');
  const hasByteOrderMark = format.byteOrderMark;
  return { text: hasByteOrderMark ? text.slice(1) : text, hasByteOrderMark };
}

const stored = ({ text, hasByteOrderMark }: ExactText) =>
  (hasByteOrderMark ? BYTE_ORDER_MARK : '') + text;

/** Explains the most common reason why a file cannot be changed, and passes on other errors. */
export function explainFileError(error: unknown, file: string): unknown {
  const { code } = error as NodeJS.ErrnoException;
  if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'EACCES') return error;
  return new ProjectFileError(
    `${path.basename(file)} is in use or protected, so nothing was changed. Close it in other programs, and try again.`,
  );
}

/**
 * Writes the changes. If one file cannot be written, or if another program has changed it in the
 * meantime, the files before it get their old text back.
 */
export async function changeFiles(edits: readonly FileEdit[]): Promise<void> {
  const started: FileEdit[] = [];
  try {
    for (const edit of edits) {
      const now = await fs.readFile(edit.file, 'utf8');
      if (now !== stored(edit.old)) throw new ProjectFileError(CHANGED_MEANWHILE);
      const text = applyTextChanges(edit.old.text, edit.changes);
      started.push(edit);
      try {
        await fs.writeFile(edit.file, stored({ ...edit.old, text }), 'utf8');
      } catch (error) {
        throw explainFileError(error, edit.file);
      }
    }
  } catch (error) {
    for (const { file, old } of started)
      await fs.writeFile(file, stored(old), 'utf8').catch(() => {});
    throw error;
  }
}
