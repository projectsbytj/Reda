/**
 * Plans a new chapter in a file of its own: where the main document can include it, and the code
 * for both files.
 */

import { keepInCode, readFonts } from './characters.ts';
import { findCommands, preambleOf } from './commands.ts';
import type { Range } from './scanLatex.ts';
import { visibleText } from './visibleText.ts';
import { escapeText, type TextChange } from './visualEdits.ts';

/** The folder for new chapters, next to the main document. */
export const CHAPTER_FOLDER = 'chapters';

/** A place in the main document where a new chapter can go. */
export interface ChapterPlace {
  /** Position in the text of the main document. */
  at: number;
  /** For the user, such as "After “Introduction”". */
  label: string;
}

/** What the window for a new chapter shows. */
export interface ChapterPlan {
  /** The main document, relative to the project folder. */
  main: string;
  /** The command for the heading, which depends on the class of the document. */
  heading: 'chapter' | 'section';
  /** The command that the document uses for its other parts. */
  command: 'input' | 'include';
  places: ChapterPlace[];
  /** Index of the place that fits best: before the references, the appendix or the end. */
  suggested: number;
}

/** Something in the main document that a chapter can go before or after. */
interface Mark {
  from: number;
  /** Quoted title or the name of a file; null for the parts that end the text. */
  name: string | null;
  /** For those: what they are, such as "before the references". */
  stop: string;
}

/** Where the normal text of a document ends. */
const STOPS: Readonly<Record<string, string>> = {
  appendix: 'before the appendix',
  appendices: 'before the appendix',
  backmatter: 'before the last part',
  bibliography: 'before the references',
  printbibliography: 'before the references',
  thebibliography: 'before the references',
  printindex: 'before the index',
  printglossary: 'before the glossary',
  printglossaries: 'before the glossary',
  printnoidxglossary: 'before the glossary',
  printnoidxglossaries: 'before the glossary',
  document: 'at the end',
};
const MARKS =
  /^(?:begin|end|part|chapter|section|input|include|subfile|appendix|backmatter|bibliography|print\w+)\*?$/;
/** Environments around whole chapters. In any other one, such as a table, there is no place. */
const WRAPPERS =
  /^(?:document|appendices|spacing|(?:single|onehalf|double)space|otherlanguage\*?)$/;
/** Lines that belong to what follows them, such as the page break before the references. */
const BELONGS_TO_NEXT =
  /^\s*(?:%.*|(?:\\(?:clearpage|cleardoublepage|newpage|pagebreak|phantomsection|bibliographystyle|addcontentsline)\s*(?:\[[^\]]*\]|\{[^{}]*\})*\s*)+)?$/;
const HAS_CHAPTERS = /^(?:report|book|memoir|scrreprt|scrbook|extreport|extbook)$/;
/** Classes that have no headings, so a chapter would stop the compile. */
const NO_HEADINGS = /^(?:letter|scrlttr2|standalone)$/;

const argument = (text: string, args: readonly Range[]) =>
  args[0] ? text.slice(args[0].from, args[0].to).trim() : '';

/** The first heading of a text as a reader sees it, or null. */
export function firstHeading(text: string): string | null {
  const [heading] = findCommands(text, /^(?:part|chapter|(?:sub)*section)\*?$/);
  return heading ? visibleText(argument(text, heading.args)).trim() || null : null;
}

/** Chooses the command for the heading of a new part; null if the class has no headings. */
export function chapterHeading(
  main: string,
  others: readonly string[],
): 'chapter' | 'section' | null {
  const [found] = findCommands(main, /^documentclass$/);
  const name = found ? argument(main, found.args) : '';
  if (NO_HEADINGS.test(name)) return null;
  const isUsed = (command: RegExp) =>
    [main, ...others].some((text) => findCommands(text, command).length > 0);
  if (HAS_CHAPTERS.test(name) || isUsed(/^chapter\*?$/)) return 'chapter';
  // The classes of universities have many names, and nearly all of them have chapters.
  return /thesis|dissertation/i.test(name) && !isUsed(/^section\*?$/) ? 'chapter' : 'section';
}

/**
 * Lists the places for a new chapter, in the order of the document.
 *
 * @param text The main document.
 * @param titleOf Returns the first heading of an included file, by its name in the document.
 * @returns Null if the text has no \begin{document}, so that there is no place.
 */
export function findChapterPlaces(
  text: string,
  heading: 'chapter' | 'section',
  titleOf: (name: string) => string | null,
): Pick<ChapterPlan, 'places' | 'suggested' | 'command'> | null {
  const start = preambleOf(text)?.to;
  if (start === undefined) return null;
  const body = findCommands(text, MARKS, { from: start, to: text.length });
  const marks: Mark[] = [];
  /** The open environments in which there is no place. */
  let depth = 0;
  let isEnded = false;
  for (const { name, from, to, args } of body) {
    const value = argument(text, args);
    const command = name.replace('*', '');
    if (command === 'begin' || command === 'end') {
      if (command === 'end' && value === 'document') {
        marks.push({ from, name: null, stop: STOPS['document']! });
        isEnded = true;
        break;
      }
      const stop = command === 'begin' && value !== 'document' ? STOPS[value] : undefined;
      if (stop && depth === 0) marks.push({ from, name: null, stop });
      if (!WRAPPERS.test(value)) depth = Math.max(0, depth + (command === 'begin' ? 1 : -1));
      continue;
    }
    if (depth > 0) continue;
    if (STOPS[command]) {
      marks.push({ from, name: null, stop: STOPS[command]! });
      continue;
    }
    // A new chapter in the middle of another one would cut that one in two.
    if (command === 'section' && heading === 'chapter') continue;
    const lineStart = text.lastIndexOf('\n', from - 1) + 1;
    if (value === '' || text.slice(lineStart, from).trim() !== '') continue;
    const isFile = ['input', 'include', 'subfile'].includes(command);
    // A file in the middle of a sentence is no chapter.
    if (isFile && !/^\s*(?:%.*)?$/m.test(text.slice(to, lineEndAfter(text, to)))) continue;
    const title = isFile ? titleOf(value) : visibleText(value).trim();
    const label = title ? `“${title}”${isFile ? ` (${value})` : ''}` : value;
    marks.push({ from, name: label, stop: '' });
  }
  if (!isEnded) marks.push({ from: text.length, name: null, stop: STOPS['document']! });

  const places: ChapterPlace[] = [];
  let suggested = -1;
  let last: Mark | null = null;
  for (const mark of marks) {
    const at = placeBefore(text, mark.from);
    if (mark.name !== null) {
      places.push({ at, label: last?.name ? `After ${last.name}` : `Before ${mark.name}` });
    } else if (last === null || last.name !== null) {
      const after = last?.name ? `After ${last.name}, ${mark.stop}` : null;
      const alone = mark.stop[0]!.toUpperCase() + mark.stop.slice(1);
      if (suggested === -1) suggested = places.length;
      places.push({ at, label: after ?? alone });
    }
    last = mark;
  }
  const isIncluding = body.some(({ name }) => name === 'include');
  return { places, suggested, command: isIncluding ? 'include' : 'input' };
}

function lineEndAfter(text: string, position: number): number {
  const end = text.indexOf('\n', position);
  return end === -1 ? text.length : end;
}

/** The end of the last line with something of its own before a position. */
function placeBefore(text: string, position: number): number {
  let start = text.lastIndexOf('\n', position - 1) + 1;
  // For example "The end.\end{document}" on one line.
  if (text.slice(start, position).trim() !== '') return position;
  while (start > 0) {
    const previous = text.lastIndexOf('\n', start - 2) + 1;
    if (!BELONGS_TO_NEXT.test(text.slice(previous, start - 1))) return start - 1;
    start = previous;
  }
  return 0;
}

/**
 * Includes a new file in the main document.
 *
 * @param at One of the places of findChapterPlaces.
 * @param path Path from the folder of the main document, without its ending.
 */
export function includeChapter(
  text: string,
  at: number,
  command: ChapterPlan['command'],
  path: string,
): TextChange[] {
  const line = text.slice(text.lastIndexOf('\n', at - 1) + 1, at);
  // A list of included files stays a list, without empty lines between them.
  const isList = /^\s*\\(?:input|include|subfile)\s*\{[^{}]*\}\s*(?:%.*)?$/.test(line);
  const isLineEnd = at === text.length || text[at] === '\n';
  const code = `${isList ? '\n' : '\n\n'}\\${command}{${path}}${isLineEnd ? '' : '\n'}`;
  const changes: TextChange[] = [{ from: at, to: at, insert: code }];
  // With this command, LaTeX would leave out every other file, also the new one.
  const [only] = command === 'include' ? findCommands(text, /^includeonly$/) : [];
  const list = only?.args[0];
  if (list) {
    const isEmpty = text.slice(list.from, list.to).trim() === '';
    changes.push({ from: list.from, to: list.from, insert: `${path}${isEmpty ? '' : ','}` });
  }
  return changes;
}

/**
 * Writes the first text of a new chapter: its heading and an empty line for the cursor.
 *
 * @param main The main document, which decides about the characters in the title.
 */
export function chapterText(title: string, heading: ChapterPlan['heading'], main: string): string {
  const quoted = title
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|[\s([])"/g, '$1“')
    .replaceAll('"', '”');
  return `\\${heading}{${keepInCode(escapeText(quoted), readFonts(main))}}\n\n`;
}
