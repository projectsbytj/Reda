/**
 * How a note is written in a LaTeX file, and how it is read again.
 *
 * A note is a comment on lines of its own, directly above the paragraph that it is about:
 *
 *     % Note by You on "the beam bends slightly"
 *     % | Can this be shorter?
 *     % Answer by AI assistant
 *     % | It has five words less now.
 *     The load is small, and the beam bends slightly.
 *
 * LaTeX skips such a line completely, with its line break, so the PDF stays the same. Every line
 * of a text starts with "|". So nothing in it can end the note or look like a comment that other
 * programs read, such as "% !TEX root".
 */

import type { Range } from './scanLatex.ts';

/** An answer below a note. */
export interface NoteAnswer {
  author: string;
  text: string;
}

/** What a note says, without its place in the file. */
export interface NoteContent {
  author: string;
  /** The words that the note is about, as a reader sees them; null for the whole paragraph. */
  quote: string | null;
  /** Which one is meant if the paragraph has the same words several times, counted from 1. */
  place: number;
  text: string;
  answers: NoteAnswer[];
}

/** A note in a text. The range goes to the end of its last line, without the line break. */
export interface WrittenNote extends NoteContent, Range {}

/** The name for the user, as long as they have not chosen another one. */
export const DEFAULT_NOTE_AUTHOR = 'You';
/** The name below answers that arrive through the MCP server. */
export const ASSISTANT_AUTHOR = 'AI assistant';
/** LaTeX cannot read lines of any length, and a longer note would not be a note anymore. */
export const MAX_NOTE_LENGTH = 20_000;
const MAX_AUTHOR_LENGTH = 60;

const ANY_NOTE = /^[ \t]*%+[ \t]*Note by /m;
const NOTE = /^[ \t]*%+[ \t]*Note by ([^"]+?)(?: on "(.*)"(?: \(place (\d{1,6})\))?)?\s*$/s;
const ANSWER = /^[ \t]*%+[ \t]*Answer by ([^"]+?)\s*$/s;
const TEXT_LINE = /^[ \t]*%+[ \t]*\| ?(.*)$/s;
/** Here LaTeX prints comments, or does not read them, so nothing in it can be a note. */
const LISTING =
  /^[^%]*?\\begin\s*\{((?:verbatim|Verbatim|lstlisting|minted|comment|filecontents|alltt)\*?)\}/;

/** Finds the notes of a text, in the order of the text. */
export function readNotes(text: string): WrittenNote[] {
  // Most documents have none, and this runs after every key.
  if (!ANY_NOTE.test(text)) return [];
  const notes: WrittenNote[] = [];
  const lines = text.split('\n');
  const starts: number[] = [];
  let start = 0;
  for (const line of lines) {
    starts.push(start);
    start += line.length + 1;
  }

  /** Reads the lines with "|" from one line on. */
  const readText = (first: number) => {
    const found: string[] = [];
    for (let index = first; index < lines.length; index++) {
      const match = TEXT_LINE.exec(lines[index]!);
      if (!match) break;
      // Only the editor turns the line breaks of Windows files into normal ones.
      found.push(match[1]!.replace(/\r$/, ''));
    }
    return found;
  };

  let listing: string | null = null;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    if (listing !== null) {
      if (line.includes(`\\end{${listing}}`)) listing = null;
      continue;
    }
    const head = NOTE.exec(line);
    const body = head ? readText(index + 1) : [];
    if (!head || body.length === 0) {
      const opened = LISTING.exec(line);
      if (opened && !line.includes(`\\end{${opened[1]!}}`, opened[0].length)) listing = opened[1]!;
      continue;
    }
    const from = starts[index]!;
    index += body.length;
    const answers: NoteAnswer[] = [];
    for (;;) {
      const answer = ANSWER.exec(lines[index + 1] ?? '');
      const answerText = answer ? readText(index + 2) : [];
      if (!answer || answerText.length === 0) break;
      answers.push({ author: answer[1]!, text: answerText.join('\n') });
      index += 1 + answerText.length;
    }
    notes.push({
      from,
      to: starts[index]! + lines[index]!.length,
      author: head[1]!,
      quote: head[2] ?? null,
      place: Number(head[3] ?? 1) || 1,
      text: body.join('\n'),
      answers,
    });
  }
  return notes;
}

/** Makes a name fit on the first line of a note. */
export function cleanAuthor(name: string): string {
  // eslint-disable-next-line no-control-regex
  const plain = name.replace(/["\u0000-\u001f\u007f\s]+/g, ' ').trim();
  return plain.slice(0, MAX_AUTHOR_LENGTH).trim() || DEFAULT_NOTE_AUTHOR;
}

/** Makes a text fit in comment lines: one kind of line break, and no control characters. */
export function cleanNoteText(text: string): string {
  return (
    text
      .replace(/\r\n?|[\v\f\u0085\u2028\u2029]/g, '\n')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000e-\u001f\u007f]/g, '')
      .slice(0, MAX_NOTE_LENGTH)
  );
}

const textLines = (text: string) =>
  cleanNoteText(text)
    .split('\n')
    .map((line) => (line === '' ? '% |' : `% | ${line}`));

/** Writes the first line of a note. */
export function noteHead({ author, quote, place }: Omit<NoteContent, 'text' | 'answers'>): string {
  const words = quote === null ? '' : ` on "${quote}"${place > 1 ? ` (place ${place})` : ''}`;
  return `% Note by ${cleanAuthor(author)}${words}`;
}

/** Writes a note as complete lines, with the line break after the last one. */
export function writeNote(note: NoteContent): string {
  const lines = [noteHead(note), ...textLines(note.text)];
  for (const { author, text } of note.answers) {
    lines.push(`% Answer by ${cleanAuthor(author)}`, ...textLines(text));
  }
  return `${lines.join('\n')}\n`;
}
