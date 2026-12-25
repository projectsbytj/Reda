/**
 * Finds lists that LaTeX leaves out of the PDF without a warning: the glossary, the list of
 * symbols (nomencl) and the index.
 *
 * LaTeX only writes the entries into a file. Another program, such as makeindex, must sort
 * them, and Reda does not run it. The document then compiles, and the list is not there.
 */

import type { Diagnostic, QuickFix } from '../diagnostics/diagnostic.ts';
import { joinWrappedLines } from '../diagnostics/latexLog.ts';
import type { Command } from '../latex/commands.ts';
import type { TextChange } from '../latex/visualEdits.ts';
import {
  codeAt,
  editOf,
  fixOf,
  lineAt,
  maskComments,
  optionRemoval,
  type SourceFile,
} from './fixes.ts';
import { findInSources, findPackages } from './places.ts';

/** One kind of list. */
interface ListKind {
  packages: RegExp;
  /** The commands that print the list. */
  prints: RegExp;
  /** Endings of the files with the sorted list. */
  endings: RegExp;
  title: string;
  explanation: string;
}

const INDEX: ListKind = {
  packages: /^i?makeidx$/,
  prints: /\\printindex(?![a-zA-Z])/,
  endings: /^ind$/,
  title: 'The index is not in the PDF',
  explanation:
    'Another program, `makeindex`, has to sort the entries, and Reda does not run it. The rest of the PDF is complete. To get the index, compile the finished document with another LaTeX program.',
};

const SYMBOLS: ListKind = {
  packages: /^nomencl$/,
  prints: /\\(?:printnomenclature|printnomencl)(?![a-zA-Z])/,
  endings: /^nls$/,
  title: 'The list of symbols is not in the PDF',
  // TODO(symbol list): Reda gets its own symbol list (Insert menu > Symbol list). When it is
  // there, replace the last two sentences with "Use Insert, Symbol list instead.", and change
  // the line about `nomencl` in README.md.
  explanation:
    'Another program, `makeindex`, has to sort the symbols of the package `nomencl`, and Reda does not run it. Write the list in the document itself instead. A table with one row for every symbol and its meaning works well.',
};

const GLOSSARY: ListKind = {
  packages: /^glossaries(?:-extra)?$/,
  prints: /\\print(?:glossary|glossaries|acronyms|symbols|numbers|index|abbreviations)(?![a-zA-Z])/,
  // \newglossary* makes names such as "units-gls". \newglossary has an ending of its own.
  endings: /^(?:gls|acr|sls|nls|ind|.+-gls|gls-abr)$/,
  title: 'The glossary is not in the PDF',
  explanation:
    'Another program, `makeglossaries`, has to sort the entries, and Reda does not run it. LaTeX can also sort them itself: with `\\makenoidxglossaries` instead of `\\makeglossaries`, and `\\printnoidxglossary` instead of `\\printglossary`.',
};

/**
 * Lists the warnings about empty lists after a compile that made a PDF.
 *
 * The log says which packages are loaded, and that LaTeX looked for a sorted list and did
 * not find one. So code in comments does not count, and neither does a list that the user has
 * sorted with another program.
 */
export function findEmptyLists(log: string, sources: readonly SourceFile[]): Diagnostic[] {
  const text = joinWrappedLines(log.split(/\r?\n/)).join('\n');
  const missing = [...text.matchAll(/No file .+?\.([\w-]+)\.$/gm)];
  const isLoaded = ({ packages }: ListKind) =>
    [...text.matchAll(/\((?:[^\s()]*\/)?([^\s()/]+)\.sty\b/g)].some((match) =>
      packages.test(match[1]!),
    );

  /** Creates the warning, or nothing if this list is fine. */
  const check = (kind: ListKind, fix?: QuickFix): Diagnostic[] => {
    const files = missing.filter((match) => kind.endings.test(match[1]!));
    const place = isLoaded(kind) && files.length > 0 ? findPrint(sources, kind.prints) : null;
    if (!place) return [];
    return [
      {
        ...place,
        severity: 'warning',
        raw: files.map(([line]) => line).join('\n'),
        title: kind.title,
        explanation: kind.explanation,
        ...(fix && { fix }),
      },
    ];
  };

  const hasIndex = isLoaded(INDEX);
  const glossary = {
    ...GLOSSARY,
    // The package can also print an index, but not together with one of the index packages.
    ...(hasIndex && {
      prints: new RegExp(GLOSSARY.prints.source.replace('|index', '')),
      endings: new RegExp(GLOSSARY.endings.source.replace('|ind', '')),
    }),
  };
  const own = findInSources(sources, /^newglossary$/).flatMap(({ source, command }) =>
    command.args[1] ? [codeAt(source.text, command.args[1]).trim()] : [],
  );
  glossary.endings = new RegExp(
    [
      glossary.endings.source,
      ...own.filter((name) => /^\w+$/.test(name)).map((name) => `^${name}$`),
    ].join('|'),
  );
  // A glossary without entries never gets a sorted file. So one sorted file is enough to know
  // that the user has sorted them.
  const isSorted = [...text.matchAll(/\([^()\n]*?\.([\w-]+)"?(?=[\s()]|$)/gm)].some((match) =>
    glossary.endings.test(match[1]!),
  );
  return [
    ...(isSorted ? [] : check(glossary, sortByLatex(sources, hasIndex))),
    ...check(SYMBOLS),
    ...check(INDEX),
  ];
}

/** The first place that prints a list, also inside the definition of a command. */
function findPrint(sources: readonly SourceFile[], prints: RegExp) {
  for (const { file, text } of sources) {
    const match = prints.exec(maskComments(text));
    if (match) return { file, line: lineAt(text, match.index) };
  }
  return null;
}

/** Commands of the package glossaries that need its other program. */
const GLOSSARY_COMMANDS =
  /^(?:makeglossaries|print(?:glossary|glossaries|acronyms|symbols|numbers|abbreviations|index))$/;
/** Short commands for one glossary, with its name. */
const GLOSSARY_NAMES: Readonly<Record<string, string>> = {
  printacronyms: '\\acronymtype',
  printsymbols: 'symbols',
  printnumbers: 'numbers',
  printindex: 'index',
};

/**
 * Lets LaTeX sort the glossary: \makenoidxglossaries and \printnoidxglossary.
 *
 * @returns Undefined when a simple replacement is not enough, or when the commands are in
 *   several files. Changing only some of them would leave a document that works worse.
 */
function sortByLatex(sources: readonly SourceFile[], hasIndex: boolean): QuickFix | undefined {
  const commands = findInSources(sources, GLOSSARY_COMMANDS).filter(
    ({ command }) => !(hasIndex && command.name === 'printindex'),
  );
  const loads = findPackages(sources, GLOSSARY.packages);
  const source = commands[0]?.source;
  if (!source || commands.some((found) => found.source !== source)) return undefined;
  // Every use must be found. One in the definition of a command, for example, is not.
  const names = hasIndex
    ? GLOSSARY_COMMANDS.source.replace('|index', '')
    : GLOSSARY_COMMANDS.source;
  const uses = new RegExp(`\\\\${names.slice(1, -1)}(?![a-zA-Z@])`, 'g');
  const count = sources.reduce(
    (sum, { text }) => sum + (maskComments(text).match(uses)?.length ?? 0),
    0,
  );
  if (count !== commands.length) return undefined;

  const edits = [];
  for (const { command } of commands) {
    const change = withoutProgram(command);
    if (!change) return undefined;
    edits.push(editOf(source.text, { from: command.from, to: change.to }, [change]));
  }

  const makes = findInSources(sources, /^make(?:noidx)?glossaries$/);
  for (const load of loads) {
    // The program bib2gls has entries that LaTeX cannot read.
    const options = maskComments(codeAt(load.source.text, load.command));
    if (/[[,]\s*record\b/.test(options)) return undefined;
    // Together with \makenoidxglossaries, the option automake is an error.
    const removal = optionRemoval(load.source.text, load.command, 'automake');
    const isFirst = load === loads[0] && makes.length === 0;
    const at = load.command.to;
    const addition = { from: at, to: at, insert: '\n\\makenoidxglossaries' };
    const changes = [...(removal ? [removal] : []), ...(isFirst ? [addition] : [])];
    if (changes.length === 0) continue;
    if (load.source !== source) return undefined;
    edits.push(editOf(source.text, load.command, changes));
  }
  if (loads.length === 0 && makes.length === 0) return undefined;
  return fixOf('Let LaTeX sort the glossary', edits);
}

/** The replacement for one command, up to the end of its name. */
function withoutProgram({ name, from, optional }: Command): TextChange | null {
  const range = { from, to: from + 1 + name.length };
  // \makeglossaries[...] mixes both ways, which has no counterpart.
  if (name === 'makeglossaries') {
    return optional ? null : { ...range, insert: '\\makenoidxglossaries' };
  }
  if (name === 'printglossary' || name === 'printglossaries') {
    return { ...range, insert: name.replace('print', '\\printnoidx') };
  }
  const type = GLOSSARY_NAMES[name];
  if (!type) return null;
  const insert = `\\printnoidxglossary[type=${type}`;
  if (!optional) return { ...range, insert: `${insert}]` };
  // The options follow directly after the new one.
  return { from, to: optional.from, insert: `${insert},` };
}
