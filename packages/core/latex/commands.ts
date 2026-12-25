/**
 * Finds commands with their arguments, for everything that reads a document without drawing
 * it: its settings, its labels, its references and the check before handing in.
 */

import type { Range } from './scanLatex.ts';

/** One command such as \title{Beams}. */
export interface Command extends Range {
  /** The name without the backslash, for example "section*". */
  name: string;
  /** The contents of the first [...], or null. */
  optional: Range | null;
  /** The contents of every {...} that follows. */
  args: Range[];
}

/** Environments that LaTeX prints as they are, so nothing in them is a command. */
const VERBATIM = /^\\begin\s*\{((?:verbatim|Verbatim|lstlisting|minted|comment|filecontents)\*?)\}/;

/** A command in one of these is only an example of what happens later. */
export const DEFINITIONS =
  /^(?:(?:re|provide)?newcommand|(?:Declare|New|Renew|Provide)\w*Command\w*|(?:re)?newenvironment|[gex]?def)\*?$/;

/**
 * Finds the bracket that ends a group.
 *
 * @param from Position after the opening bracket.
 * @returns Position of the closing one, or null.
 */
export function groupEnd(
  text: string,
  from: number,
  close: '}' | ']' = '}',
  limit = text.length,
): number | null {
  let braces = 0;
  for (let i = from; i < limit; i++) {
    const char = text[i];
    if (char === '\\') i++;
    else if (char === '%') {
      const end = text.indexOf('\n', i);
      if (end === -1) return null;
      i = end;
    } else if (braces === 0 && char === close) return i;
    else if (char === '{') braces++;
    else if (char === '}' && --braces < 0) return null;
  }
  return null;
}

/**
 * Finds all commands with a name that matches, in the order of the text.
 *
 * Comments, code listings and the definitions of commands are left out. A command inside the
 * argument of another one is found too.
 */
export function findCommands(text: string, names: RegExp, range?: Range): Command[] {
  const found: Command[] = [];
  const limit = range?.to ?? text.length;
  const special = /[\\%]/g;
  special.lastIndex = range?.from ?? 0;
  for (let match = special.exec(text); match && match.index < limit; match = special.exec(text)) {
    const from = match.index;
    if (match[0] === '%') {
      const end = text.indexOf('\n', from);
      if (end === -1) break;
      special.lastIndex = end;
      continue;
    }
    const name = /^[a-zA-Z@]+\*?/.exec(text.slice(from + 1, from + 60))?.[0];
    if (!name) {
      special.lastIndex = from + 2;
      continue;
    }
    const nameEnd = from + 1 + name.length;
    special.lastIndex = nameEnd;
    if (name === 'begin') {
      const verbatim = VERBATIM.exec(text.slice(from, from + 60));
      if (verbatim) {
        const end = text.indexOf(`\\end{${verbatim[1]!}}`, from);
        if (end === -1) break;
        special.lastIndex = end;
        continue;
      }
    }
    if (name === 'verb' || name === 'verb*') {
      const end = text.indexOf(text[nameEnd] ?? '\n', nameEnd + 1);
      if (end !== -1) special.lastIndex = end + 1;
      continue;
    }
    const isDefinition = DEFINITIONS.test(name);
    if (!isDefinition && !names.test(name)) continue;
    const command = readArguments(text, { from, name, nameEnd }, limit);
    if (names.test(name)) found.push(command);
    if (isDefinition) special.lastIndex = Math.max(command.to, nameEnd);
  }
  return found;
}

/** Reads the groups after a command. Only the first one may have a space or a line before it. */
function readArguments(
  text: string,
  { from, name, nameEnd }: { from: number; name: string; nameEnd: number },
  limit: number,
): Command {
  const command: Command = { name, from, to: nameEnd, optional: null, args: [] };
  // \newcommand\name{...} and \def\name{...} have the new name without braces.
  const bare = DEFINITIONS.test(name) && /^\s*\\[a-zA-Z@]+[#\d]*/.exec(text.slice(nameEnd));
  let at = nameEnd + (bare ? bare[0].length : 0);
  if (!bare) {
    const space = /^[ \t]*\n?[ \t]*(?=[[{])/.exec(text.slice(at, at + 200));
    if (space) at += space[0].length;
  }
  while (at < limit && (text[at] === '{' || text[at] === '[')) {
    const isOptional = text[at] === '[';
    const end = groupEnd(text, at + 1, isOptional ? ']' : '}', limit);
    if (end === null) break;
    const inner = { from: at + 1, to: end };
    if (!isOptional) command.args.push(inner);
    else command.optional ??= inner;
    at = end + 1;
    command.to = at;
  }
  return command;
}

/** The part before \begin{document}, or null if the file has none, like an included file. */
export function preambleOf(text: string): Range | null {
  const begin = findCommands(text, /^begin$/).find(
    ({ args }) => args[0] && text.slice(args[0].from, args[0].to) === 'document',
  );
  return begin ? { from: 0, to: begin.from } : null;
}
