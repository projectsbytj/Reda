/**
 * Joins two texts that were both made from the same older one.
 *
 * What only one side has changed is taken over. Where both sides have changed the same passage,
 * only the user can know what is right, so the result has a question there. Nothing is ever
 * written into the document to mark such a place, as Git does.
 */

import { diffArrays } from 'diff';

/** A passage that both sides have changed in different ways. */
export interface PassageConflict {
  /** Its first line in the joined text, counted from 1, if the user keeps "ours". */
  line: number;
  /** The passage in the older text that both were made from. */
  base: string;
  /** The passage on the branch that the user is on. */
  ours: string;
  /** The passage on the branch that is merged into it. */
  theirs: string;
}

/** Text that is certain, or a question. */
export type MergePart = string | PassageConflict;

/** What to keep of a passage or file that both sides have changed. */
export const MERGE_CHOICES = ['ours', 'theirs', 'both'] as const;
export type MergeChoice = (typeof MERGE_CHOICES)[number];

/** Above this number of differences, a comparison would take too long. */
const MAX_EDITS = 3000;

const LINES = /[^\n]*\n|[^\n]+$/g;
/** A sentence with the space after it. A paragraph in LaTeX often is one long line. */
const SENTENCES = /[^\n]*?(?:[.!?]+["')\]}]*\s+|\n)|[^\n]+$/g;

/** Pieces of the older text that one side has replaced by others. */
interface Edit {
  start: number;
  end: number;
  pieces: string[];
}

function editsBetween(base: string[], side: string[]): Edit[] {
  const changes = diffArrays(base, side, { maxEditLength: MAX_EDITS });
  if (!changes) return [{ start: 0, end: base.length, pieces: side }];
  const edits: Edit[] = [];
  let position = 0;
  for (const { value, added, removed } of changes) {
    if (!added && !removed) {
      position += value.length;
      continue;
    }
    let edit = edits.at(-1);
    if (edit?.end !== position) edits.push((edit = { start: position, end: position, pieces: [] }));
    if (added) edit.pieces.push(...value);
    else edit.end = position += value.length;
  }
  return edits;
}

/** The text of a range of the older pieces after some edits in it. */
function applyEdits(base: string[], start: number, end: number, edits: Edit[]): string {
  let text = '';
  let position = start;
  for (const edit of edits) {
    text += base.slice(position, edit.start).join('') + edit.pieces.join('');
    position = edit.end;
  }
  return text + base.slice(position, end).join('');
}

/** Joins pieces. Changes that touch each other count as changes of the same passage. */
function mergePieces(
  base: string[],
  ours: string[],
  theirs: string[],
): (string | Omit<PassageConflict, 'line'>)[] {
  const ourEdits = editsBetween(base, ours);
  const theirEdits = editsBetween(base, theirs);
  const parts: (string | Omit<PassageConflict, 'line'>)[] = [];
  let position = 0;
  while (ourEdits[0] || theirEdits[0]) {
    const start = Math.min(ourEdits[0]?.start ?? Infinity, theirEdits[0]?.start ?? Infinity);
    let end = start;
    const ourGroup: Edit[] = [];
    const theirGroup: Edit[] = [];
    // Takes edits as long as one starts in the range or touches it, which can make it longer.
    const take = (edits: Edit[], group: Edit[]) => {
      const [edit] = edits;
      if (!edit || edit.start > end) return false;
      group.push(edit);
      edits.shift();
      end = Math.max(end, edit.end);
      return true;
    };
    while (take(ourEdits, ourGroup) || take(theirEdits, theirGroup));
    parts.push(base.slice(position, start).join(''));
    position = end;
    const ourText = applyEdits(base, start, end, ourGroup);
    const theirText = applyEdits(base, start, end, theirGroup);
    if (theirGroup.length === 0 || ourText === theirText) parts.push(ourText);
    else if (ourGroup.length === 0) parts.push(theirText);
    else parts.push({ base: base.slice(start, end).join(''), ours: ourText, theirs: theirText });
  }
  parts.push(base.slice(position).join(''));
  return parts;
}

const piecesOf = (text: string, pattern: RegExp) => text.match(pattern) ?? [];

/** Joins two texts, first by lines and then by sentences in the lines that both have changed. */
export function mergeTexts(base: string, ours: string, theirs: string): MergePart[] {
  const parts: MergePart[] = [];
  let line = 1;
  const countLines = (text: string) => (line += text.split('\n').length - 1);
  const add = (part: string | Omit<PassageConflict, 'line'>) => {
    if (typeof part === 'string') {
      if (part === '') return;
      if (typeof parts.at(-1) === 'string') parts[parts.length - 1] += part;
      else parts.push(part);
      countLines(part);
    } else {
      parts.push({ line, ...part });
      countLines(part.ours);
    }
  };
  for (const part of mergePieces(
    piecesOf(base, LINES),
    piecesOf(ours, LINES),
    piecesOf(theirs, LINES),
  )) {
    if (typeof part === 'string') add(part);
    else {
      for (const smaller of mergePieces(
        piecesOf(part.base, SENTENCES),
        piecesOf(part.ours, SENTENCES),
        piecesOf(part.theirs, SENTENCES),
      )) {
        add(smaller);
      }
    }
  }
  return parts;
}

/** The text of a passage after the user has decided. */
export function chooseText({ ours, theirs }: PassageConflict, choice: MergeChoice): string {
  if (choice !== 'both') return choice === 'ours' ? ours : theirs;
  // The last line of a file and the last sentence of a line have nothing after them.
  const isJoined = ours === '' || theirs === '' || /\s$/.test(ours);
  return ours + (isJoined ? '' : theirs.includes('\n') ? '\n' : ' ') + theirs;
}
