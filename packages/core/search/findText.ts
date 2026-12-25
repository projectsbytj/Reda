/**
 * Finds plain text in a file, for "Find in all files".
 */

import type { Range } from '../latex/scanLatex.ts';

/** What to look for. */
export interface TextSearch {
  /** Plain text on one line. */
  text: string;
  matchCase: boolean;
  /** True to find "beam" but not "beams". */
  wholeWord: boolean;
}

/** One place with the text. */
export interface FoundPlace extends Range {
  /** Counted from 1. */
  line: number;
  /** The text around it on the same line, shortened if it is long. */
  before: string;
  match: string;
  after: string;
}

/** The places in one file. */
export interface FoundFile {
  file: string;
  /** All places, also those that are not listed. */
  count: number;
  places: FoundPlace[];
}

export interface FoundText {
  files: FoundFile[];
  /** All places in all files. */
  count: number;
  /** Files that could not be searched, because they are not UTF-8. */
  unreadable: string[];
}

/** Characters of the line that are shown before and after a place. */
const SHOWN_BEFORE = 40;
const SHOWN_AFTER = 160;
const WORD = '[\\p{L}\\p{N}\\p{M}_]';

/** Makes the pattern for a search. Null if there is nothing to look for. */
function patternOf({ text, matchCase, wholeWord }: TextSearch): RegExp | null {
  if (text === '') return null;
  const plain = text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
  const isWord = (char: string | undefined) =>
    char !== undefined && new RegExp(WORD, 'u').test(char);
  const chars = [...text];
  // The sign at the edge of "\alpha" or "10%" already ends a word.
  const start = wholeWord && isWord(chars[0]) ? `(?<!${WORD})` : '';
  const end = wholeWord && isWord(chars.at(-1)) ? `(?!${WORD})` : '';
  return new RegExp(start + plain + end, matchCase ? 'gu' : 'giu');
}

/** Finds all places with a text. */
export function findText(content: string, search: TextSearch): Range[] {
  const pattern = patternOf(search);
  if (!pattern) return [];
  return [...content.matchAll(pattern)].map((match) => ({
    from: match.index,
    to: match.index + match[0].length,
  }));
}

/** Adds the line and the text around it to some places, which must be sorted. */
export function describePlaces(content: string, places: readonly Range[]): FoundPlace[] {
  let line = 1;
  let at = 0;
  return places.map(({ from, to }) => {
    for (let next = content.indexOf('\n', at); next !== -1 && next < from;) {
      line++;
      at = next + 1;
      next = content.indexOf('\n', at);
    }
    const start = content.lastIndexOf('\n', from - 1) + 1;
    const lineEnd = content.indexOf('\n', to);
    const end = lineEnd === -1 ? content.length : lineEnd;
    const before = content.slice(start, from).trimStart();
    const after = content.slice(to, end).trimEnd();
    return {
      from,
      to,
      line,
      before: before.length > SHOWN_BEFORE ? `…${before.slice(-SHOWN_BEFORE)}` : before,
      match: content.slice(from, to),
      after: after.length > SHOWN_AFTER ? `${after.slice(0, SHOWN_AFTER)}…` : after,
    };
  });
}
