/**
 * Makes and applies one-click fixes that are more than one replacement on one line.
 *
 * A fix names the text to replace and not its position, because the user can type between
 * the compile and the click. locateFix finds the text again.
 */

import type { FixEdit, QuickFix } from '../diagnostics/diagnostic.ts';
import type { Command } from '../latex/commands.ts';
import { optionsIn } from '../latex/documentSettings.ts';
import type { Range } from '../latex/scanLatex.ts';
import type { TextChange, TextEdit } from '../latex/visualEdits.ts';

/** One file of the document. Its lines end with "\n", as in the editor. */
export interface SourceFile {
  /** Full path. */
  file: string;
  text: string;
}

/** The text of a range. */
export const codeAt = (text: string, { from, to }: Range): string => text.slice(from, to);

/** The line of a position, counted from 1. */
export const lineAt = (text: string, position: number): number =>
  text.slice(0, position).split('\n').length;

/** Replaces comments with spaces, so that all positions stay the same. */
export const maskComments = (text: string): string =>
  text.replace(
    /(?<!\\)((?:\\\\)*)(%.*)$/gm,
    (_, slashes: string, comment: string) => slashes + ' '.repeat(comment.length),
  );

/**
 * Turns changes of a part of the text into one replacement.
 *
 * @param part The text that the fix looks for later. It must be long enough to be found
 *   again without a mistake, so usually it is a complete command.
 */
export function editOf(text: string, part: Range, changes: readonly TextChange[]): FixEdit {
  let replace = '';
  let at = part.from;
  for (const change of [...changes].sort((a, b) => a.from - b.from)) {
    replace += text.slice(at, change.from) + change.insert;
    at = change.to;
  }
  replace += text.slice(at, part.to);
  return { line: lineAt(text, part.from), find: codeAt(text, part), replace };
}

/** Puts several replacements behind one button. */
export function fixOf(label: string, edits: readonly FixEdit[]): QuickFix | undefined {
  const [first, ...more] = edits;
  return first && { label, ...first, ...(more.length > 0 && { more }) };
}

/** Removes code, with its line if nothing else is on it. */
export function removalOf(text: string, { from, to }: Range): FixEdit {
  const start = text.lastIndexOf('\n', from - 1) + 1;
  const lineEnd = text.indexOf('\n', to);
  const end = lineEnd === -1 ? text.length : lineEnd;
  const isAlone = !text.slice(start, from).trim() && !text.slice(to, end).trim();
  const part = isAlone
    ? { from: start, to: Math.min(end + 1, text.length) }
    : { from, to: to + /^[ \t]*/.exec(text.slice(to, end))![0].length };
  return editOf(text, part, [{ ...part, insert: '' }]);
}

/** Removes an option such as [pdftex] from a command. Null if the command does not have it. */
export function optionRemoval(text: string, command: Command, name: string): TextChange | null {
  const { optional } = command;
  // Without the comments, because one may stand in front of the option.
  const code = maskComments(text);
  const options = optionsIn(code, optional);
  const index = options.findIndex(({ key }) => key === name);
  if (!optional || index === -1) return null;
  // Without options, the brackets go too.
  if (options.length === 1) return { from: optional.from - 1, to: optional.to + 1, insert: '' };
  /** Where an option starts and ends, without the spaces and comments around it. */
  const placeOf = (option: Range): Range => {
    const item = codeAt(code, option);
    const start = option.from + item.length - item.trimStart().length;
    return { from: start, to: option.from + item.trimEnd().length };
  };
  const option = options[index]!;
  const { from, to } = placeOf(option);
  const next = options[index + 1];
  // Comments stay. An empty line must not, because LaTeX does not allow one here.
  if (next) {
    const nextFrom = placeOf(next).from;
    const hasComment = text.slice(option.to + 1, nextFrom).trim() !== '';
    return { from, to: hasComment ? option.to + 1 : nextFrom, insert: '' };
  }
  const hasComment = text.slice(option.from, from).trim() !== '';
  return { from: hasComment ? text.lastIndexOf('\n', from) : option.from - 1, to, insert: '' };
}

/**
 * Finds the places of a fix in the text of now.
 *
 * @returns The changes as one edit, or null if the text to replace is not there anymore.
 */
export function locateFix(text: string, fix: QuickFix): TextEdit | null {
  const found: { place: Range; change: TextChange }[] = [];
  for (const edit of [fix, ...(fix.more ?? [])]) {
    const place = nearest(
      text,
      edit,
      found.map((other) => other.place),
    );
    if (!place) return null;
    found.push({ place, change: smallest(edit, place) });
  }
  const changes = found.map(({ change }) => change).sort((a, b) => a.from - b.from);
  // The cursor goes behind the first replacement, wherever the others are.
  const main = found[0]!.place;
  const cursor = changes
    .filter(({ from }) => from <= main.to)
    .reduce((at, { from, to, insert }) => at + insert.length - (to - from), main.to);
  return { changes, cursor };
}

/** Finds the text of an edit, as close to its line as possible, but not in a taken place. */
function nearest(text: string, { line, find }: FixEdit, taken: readonly Range[]): Range | null {
  let best: Range | null = null;
  let bestDistance = Infinity;
  let current = 1;
  let counted = 0;
  for (let from = text.indexOf(find); find && from !== -1; from = text.indexOf(find, from + 1)) {
    current += text.slice(counted, from).split('\n').length - 1;
    counted = from;
    const place = { from, to: from + find.length };
    const distance = Math.abs(current - line);
    const isTaken = taken.some((other) => other.from < place.to && place.from < other.to);
    if (!isTaken && distance < bestDistance) {
      best = place;
      bestDistance = distance;
    }
  }
  return best;
}

/** Leaves out what an edit does not change, so that only the needed characters change. */
function smallest({ find, replace }: FixEdit, { from }: Range): TextChange {
  const limit = Math.min(find.length, replace.length);
  let start = 0;
  while (start < limit && find[start] === replace[start]) start++;
  let end = 0;
  while (end < limit - start && find.at(-1 - end) === replace.at(-1 - end)) end++;
  return {
    from: from + start,
    to: from + find.length - end,
    insert: replace.slice(start, replace.length - end),
  };
}
