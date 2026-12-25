/**
 * Finds the places where a LaTeX file names another file of the project, such as \input{beams},
 * and calculates how to rename or remove such a name.
 *
 * It only knows names. Which file a name leads to depends on folders; see project/fileUses.ts.
 */

import { findCommands } from './commands.ts';
import type { Range } from './scanLatex.ts';
import type { TextChange } from './visualEdits.ts';

/** A place where another file is named. The range is only the name, without braces or quotes. */
export interface FileLink extends Range {
  /** The command without its backslash; "root" for the comment that names the main document. */
  command: string;
  name: string;
  /** Names to try, the way LaTeX does: with the usual ending, and as it is written. */
  candidates: string[];
  /** LaTeX starts at the folder of the main document. Only a few names start at the file itself. */
  isFromFile: boolean;
  /** The command with its arguments. */
  whole: Range;
  /** The part between the braces, which can be a list of names; null without braces. */
  list: Range | null;
}

/** A line that names a file, for the user to read before something happens to that file. */
export interface FileUse {
  /** The file with the line, relative to the project folder. */
  file: string;
  /** Counted from 1. */
  line: number;
  /** The line without the spaces around it. */
  text: string;
  /** False if Reda cannot change that file, because it is not UTF-8. */
  canChange: boolean;
}

/** What the user should know before a file is renamed or deleted. */
export interface FileUses {
  uses: FileUse[];
  /** True if the file is a complete document and not only a part of one. */
  isMain: boolean;
}

/** The usual ending for every command that names files. */
const ENDINGS: Readonly<Record<string, string>> = {
  input: '.tex',
  include: '.tex',
  includeonly: '.tex',
  subfile: '.tex',
  subfileinclude: '.tex',
  InputIfFileExists: '.tex',
  bibliography: '.bib',
  addbibresource: '.bib',
  addglobalbib: '.bib',
  addsectionbib: '.bib',
  usepackage: '.sty',
  RequirePackage: '.sty',
  documentclass: '.cls',
  LoadClass: '.cls',
};
const COMMANDS = new RegExp(`^(?:${Object.keys(ENDINGS).join('|')})$`);
/** Commands with several names, separated by commas. */
const LISTS = /^(?:includeonly|bibliography|usepackage|RequirePackage)$/;
/** Without one of these files, the document cannot start or end, so the line cannot just go. */
const NEEDED = /^(?:documentclass|LoadClass)$/;
/** TeXstudio, Overleaf and others use this comment to name the main document. */
const ROOT = /^%\s*!TEX\s+root\s*=\s*(.+?)\s*$/im;

/** Names that LaTeX tries for a name with a usual ending. */
function candidatesOf(name: string, ending: string): string[] {
  return name.toLowerCase().endsWith(ending) ? [name] : [name + ending, name];
}

/** Finds all names of files in a text, in the order of the text. Comments do not count. */
export function findFileLinks(text: string): FileLink[] {
  const links: FileLink[] = [];
  const add = (command: string, range: Range, whole: Range, list: Range | null, isRoot = false) => {
    let { from, to } = range;
    while (from < to && /[\s"]/.test(text[from]!)) from++;
    while (to > from && /[\s"]/.test(text[to - 1]!)) to--;
    // A name with a command in it, such as \jobname, is only known to LaTeX.
    if (from === to || /[\\{}%#]/.test(text.slice(from, to))) return;
    const name = text.slice(from, to);
    const ending = isRoot ? '.tex' : ENDINGS[command]!;
    const candidates = candidatesOf(name, ending);
    links.push({ command, from, to, name, candidates, isFromFile: isRoot, whole, list });
  };

  const root = ROOT.exec(text);
  if (root) {
    const whole = { from: root.index, to: root.index + root[0].length };
    const from = root.index + root[0].lastIndexOf(root[1]!);
    add('root', { from, to: from + root[1]!.length }, whole, null, true);
  }

  for (const { name, from, to, args, optional } of findCommands(text, COMMANDS)) {
    const whole = { from, to };
    const list = args[0];
    if (!list) {
      // \input beams, which TeX itself allows.
      const plain = name === 'input' && /^\s+("[^"\n]*"|[^\s\\{}%"]+)/.exec(text.slice(to));
      if (!plain) continue;
      const end = to + plain[0].length;
      add(name, { from: end - plain[1]!.length, to: end }, { from, to: end }, null);
      continue;
    }
    // A part made with the package subfiles names its main document in the brackets.
    if (
      name === 'documentclass' &&
      optional &&
      /^\s*subfiles\s*$/.test(text.slice(list.from, list.to))
    )
      add('subfiles', optional, whole, null, true);
    if (!LISTS.test(name)) {
      add(name, list, whole, list);
      continue;
    }
    let start = list.from;
    for (const part of text.slice(list.from, list.to).split(',')) {
      add(name, { from: start, to: start + part.length }, whole, list);
      start += part.length + 1;
    }
  }
  return links.sort((a, b) => a.from - b.from);
}

/**
 * Writes the new name of a file in a link. The folder and the way it is written, with or without
 * the ending, stay as they are.
 *
 * @param oldName The old name of the file without its folder, such as "beams.tex".
 * @param newName The new one.
 */
export function renameLink(
  text: string,
  link: FileLink,
  oldName: string,
  newName: string,
): TextChange {
  const start = link.from + link.name.lastIndexOf('/') + 1;
  const written = text.slice(start, link.to);
  const hasEnding = written.toLowerCase() === oldName.toLowerCase();
  const insert = hasEnding ? newName : newName.replace(/\.[^.]*$/, '');
  // Without braces, a space would end the name.
  if (link.command === 'input' && !link.list && insert.includes(' ') && text[link.from - 1] !== '"')
    return { from: link.from, to: link.to, insert: `"${text.slice(link.from, start)}${insert}"` };
  return { from: start, to: link.to, insert };
}

/**
 * Removes a link: its command, or only its name from a list. A line that is empty then goes too.
 *
 * @returns Null if the document cannot do without it.
 */
export function removeLink(text: string, link: FileLink): TextChange | null {
  if (NEEDED.test(link.command) || link.command === 'subfiles') return null;
  if (link.list) {
    const before = text.slice(link.list.from, link.from);
    const after = text.slice(link.to, link.list.to);
    if (before.includes(',')) {
      return { from: link.list.from + before.lastIndexOf(','), to: link.to, insert: '' };
    }
    if (after.includes(',')) {
      return { from: link.from, to: link.to + after.indexOf(',') + 1, insert: '' };
    }
  }
  const { from, to } = link.whole;
  const lineStart = text.lastIndexOf('\n', from - 1) + 1;
  const nextLine = text.indexOf('\n', to) + 1 || text.length;
  const isAlone = (text.slice(lineStart, from) + text.slice(to, nextLine)).trim() === '';
  return isAlone ? { from: lineStart, to: nextLine, insert: '' } : { from, to, insert: '' };
}

/** Applies changes that do not overlap, in any order. */
export function applyTextChanges(text: string, changes: readonly TextChange[]): string {
  let result = '';
  let at = 0;
  for (const { from, to, insert } of [...changes].sort((a, b) => a.from - b.from)) {
    result += text.slice(at, from) + insert;
    at = to;
  }
  return result + text.slice(at);
}
