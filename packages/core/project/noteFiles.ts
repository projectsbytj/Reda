/** Lists, answers and removes the notes in the files of a project, for the MCP server. */

import fs from 'node:fs/promises';
import path from 'node:path';
import type { NoteAnswer } from '../latex/noteFormat.ts';
import { applyTextChanges } from '../latex/fileLinks.ts';
import { answerNote, findNotes, placeOfNote, removeNote, splitNotes } from '../latex/notes.ts';
import type { PlacedNote } from '../latex/notes.ts';
import type { TextChange } from '../latex/visualEdits.ts';
import {
  encodeText,
  listProjectFiles,
  ProjectFileError,
  readTextFile,
  resolveInside,
} from './projectFiles.ts';

/** A note as another program sees it. */
export interface NoteInFile {
  id: string;
  file: string;
  /** Line of the words or of the paragraph, counted from 1. */
  line: number;
  author: string;
  note: string;
  answers: NoteAnswer[];
  /** The exact words, or null for the whole paragraph. */
  quote: string | null;
  /** False if the words have changed since the note was written. */
  isQuoteThere: boolean;
  /** The LaTeX code that the note belongs to, without the lines of any notes. */
  paragraph: string;
}

const lineAt = (text: string, position: number) => text.slice(0, position).split('\n').length;

/**
 * Lists the notes of one file, or of all files of the project.
 *
 * @param file Relative to the project folder.
 */
export async function listNotes(root: string, file?: string): Promise<NoteInFile[]> {
  const files =
    file === undefined
      ? (await listProjectFiles(root)).filter((name) => /\.tex$/i.test(name))
      : [file];
  const found: NoteInFile[] = [];
  for (const name of files) {
    const read = resolveInside(root, name).then(readTextFile);
    // One file that Reda cannot read must not hide the notes of the others.
    const result = file === undefined ? await read.catch(() => null) : await read;
    if (!result) continue;
    const { text } = result;
    for (const note of findNotes(text)) {
      found.push({
        id: note.id,
        file: name,
        line: lineAt(text, placeOfNote(note).from),
        author: note.author,
        note: note.text,
        answers: note.answers,
        quote: note.quote,
        isQuoteThere: note.quote === null || note.words !== null,
        paragraph: note.block
          ? splitNotes(text.slice(note.block.line, note.block.to)).text.trimEnd()
          : '',
      });
    }
  }
  return found;
}

/** Called before the file is written, with the text before the edit. */
type OnEdit = (text: string, change: TextChange) => Promise<void>;

/** Changes one note of a file, and nothing else in it. */
async function changeFile(
  root: string,
  file: string,
  id: string,
  change: (text: string, note: PlacedNote) => TextChange | undefined,
  onEdit?: OnEdit,
): Promise<void> {
  const fullPath = await resolveInside(root, file);
  const { text, format } = await readTextFile(fullPath);
  const note = findNotes(text).find((entry) => entry.id === id);
  if (!note) {
    throw new ProjectFileError(
      `${path.basename(file)} has no note with the id ${id}. The user may have changed or removed it; list the notes again.`,
    );
  }
  const edit = change(text, note);
  if (!edit) return;
  await onEdit?.(text, edit);
  await fs.writeFile(fullPath, encodeText(applyTextChanges(text, [edit]), format), 'utf8');
}

/** Writes an answer below a note. */
export async function answerNoteInFile(
  root: string,
  file: string,
  id: string,
  answer: { author: string; text: string },
  onEdit?: OnEdit,
): Promise<void> {
  if (answer.text.trim() === '') throw new ProjectFileError('The answer is empty.');
  await changeFile(
    root,
    file,
    id,
    (text, note) => answerNote(text, note, answer.author, answer.text.trim())?.changes[0],
    onEdit,
  );
}

/** Removes a note, because what it asks for is done. */
export const removeNoteInFile = (root: string, file: string, id: string, onEdit?: OnEdit) =>
  changeFile(root, file, id, (text, note) => removeNote(text, note).changes[0], onEdit);
