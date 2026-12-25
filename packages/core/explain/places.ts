/**
 * Finds the real place of a problem in all files of a document, together with its fix.
 *
 * The searches in locators.ts only look at the file that LaTeX names. Here LaTeX names a file
 * of a package, or no file at all, or the fix has to change more than one line.
 */

import type { QuickFix } from '../diagnostics/diagnostic.ts';
import { findCommands, groupEnd, preambleOf, type Command } from '../latex/commands.ts';
import { optionsIn } from '../latex/documentSettings.ts';
import { loadPackage } from '../latex/insertFloat.ts';
import type { Range } from '../latex/scanLatex.ts';
import type { TextChange } from '../latex/visualEdits.ts';
import {
  codeAt,
  editOf,
  fixOf,
  lineAt,
  maskComments,
  optionRemoval,
  removalOf,
  type SourceFile,
} from './fixes.ts';

/** What a search can use. */
export interface PlaceInput {
  /** The main document first, then all files it includes. */
  sources: readonly SourceFile[];
  /** The place that LaTeX reported. */
  file: string;
  line: number | null;
  /** Values found by the rule's patterns. A search can add more. */
  values: Record<string, string>;
}

/** The better place. Without a file and line, the reported ones stay. */
export interface Place {
  file?: string;
  line?: number;
  fix?: QuickFix | undefined;
}

/** Returns null when the rule does not fit after all. */
type PlaceFinder = (input: PlaceInput) => Place | null;

/** A command together with the file it is in. */
interface Found {
  source: SourceFile;
  command: Command;
}

/** Finds commands in all files of the document. */
export function findInSources(sources: readonly SourceFile[], names: RegExp): Found[] {
  return sources.flatMap((source) =>
    findCommands(source.text, names).map((command) => ({ source, command })),
  );
}

/** The names in the first {...} of a command, such as the packages of \usepackage{a,b}. */
function namesOf(text: string, { args }: Command): string[] {
  return args[0]
    ? codeAt(maskComments(text), args[0])
        .split(',')
        .map((name) => name.trim())
    : [];
}

/** Finds the lines that load one of these packages. */
export function findPackages(sources: readonly SourceFile[], names: RegExp): Found[] {
  return findInSources(sources, /^(?:usepackage|RequirePackage)$/).filter(({ source, command }) =>
    namesOf(source.text, command).some((name) => names.test(name)),
  );
}

/** Describes the place of a command. */
export const placeOf = ({ source, command }: Found, fix?: QuickFix | undefined): Place => ({
  file: source.file,
  line: lineAt(source.text, command.from),
  ...(fix && { fix }),
});

/** The line that loads biblatex. The fix lets it use BibTeX. */
const biblatex: PlaceFinder = ({ sources }) => {
  const loads = findPackages(sources, /^biblatex$/);
  if (!loads[0]) return {};
  const { source } = loads[0];
  // Two branches of an \if can both load it.
  const edits = loads
    .filter((load) => load.source === source)
    .flatMap(({ command }) => {
      const changes = bibtexBackend(source.text, command);
      return changes ? [editOf(source.text, command, changes)] : [];
    });
  return placeOf(loads[0], fixOf('Use BibTeX instead', edits));
};

/** Sets the option backend=bibtex. Null if it is set already. */
function bibtexBackend(text: string, command: Command): TextChange[] | null {
  const { from, optional } = command;
  const code = maskComments(text);
  const backend = optionsIn(code, optional).findLast(({ key }) => key === 'backend');
  if (backend) {
    if (backend.value === 'bibtex') return null;
    const option = codeAt(code, backend);
    const start = option.length - option.trimStart().length;
    const end = option.trimEnd().length;
    return [{ from: backend.from + start, to: backend.from + end, insert: 'backend=bibtex' }];
  }
  if (namesOf(text, command).length > 1) {
    // Options in the brackets go to all packages of the line, and the others do not know it.
    const insert = '\\PassOptionsToPackage{backend=bibtex}{biblatex}\n';
    return [{ from, to: from, insert }];
  }
  if (!optional) {
    const at = from + 1 + command.name.length;
    return [{ from: at, to: at, insert: '[backend=bibtex]' }];
  }
  const isEmpty = !codeAt(code, optional).trim();
  const insert = isEmpty ? 'backend=bibtex' : 'backend=bibtex,';
  return [{ from: optional.from, to: optional.from, insert }];
}

/** The line that loads biblatex, when its style refuses BibTeX. */
const biblatexStyle: PlaceFinder = ({ sources }) => {
  const load = findPackages(sources, /^biblatex/)[0];
  return load ? placeOf(load) : {};
};

/** Settings of pdfTeX with a text in braces, and how many. All others have a number. */
const PDFTEX_GROUPS: Readonly<Record<string, number>> = {
  pdfcatalog: 1,
  pdfglyphtounicode: 2,
  pdfinfo: 1,
  pdfmapfile: 1,
  pdfmapline: 1,
  pdfnames: 1,
  pdfpageattr: 1,
  pdfpageresources: 1,
  pdfpagesattr: 1,
  pdftrailer: 1,
  pdftrailerid: 1,
};
/** The value after a setting such as \pdfminorversion, for example "=7" or " = 210mm". */
const PDFTEX_VALUE =
  /^(?:[ \t]*=[ \t]*|[ \t]*)[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:[ \t]*(?:true[ \t]*)?(?:pt|mm|cm|in|bp|sp|dd|pc|em|ex)(?![a-zA-Z]))?(?![\d.])/;
/** In front of a setting, these mean that the text only reads it or gives it a new meaning. */
const READS_SETTING =
  /\\(?:if(?:num|dim|odd|case|x|cat|defined)?|unless|the|number|romannumeral|expandafter|noexpand|string|let|def|edef|gdef|xdef|advance|multiply|divide)[ \t]*$/;
/** Settings of glyphtounicode.tex, which belongs to pdfTeX. */
const GLYPHS =
  /\\input\s*(?:\{\s*glyphtounicode(?:\.tex)?\s*\}|glyphtounicode(?:\.tex)?(?![\w.-]))/g;

/** The range of a setting of pdfTeX with its value, or null if it is not a simple setting. */
function pdftexSetting(text: string, from: number, name: string): Range | null {
  if (READS_SETTING.test(text.slice(Math.max(0, from - 40), from))) return null;
  const nameEnd = from + 1 + name.length;
  const groups = PDFTEX_GROUPS[name];
  let to = nameEnd;
  if (groups) {
    for (let count = 0; count < groups; count++) {
      const open = /^\s*\{/.exec(text.slice(to));
      const end = open && groupEnd(text, to + open[0].length);
      if (!end) return null;
      to = end + 1;
    }
  } else {
    const value = PDFTEX_VALUE.exec(text.slice(nameEnd));
    if (!value) return null;
    to += value[0].length;
  }
  // These belong to the setting: a prefix, and the \relax that ends a number.
  const prefix = /\\(?:global|immediate)[ \t]*$/.exec(text.slice(0, from))?.[0].length ?? 0;
  const relax = /^[ \t]*\\relax(?![a-zA-Z@])/.exec(text.slice(to))?.[0].length ?? 0;
  return { from: from - prefix, to: to + relax };
}

/** A setting that only pdfTeX has. LaTeX can report it where a macro with it is used. */
const pdftexLine: PlaceFinder = ({ sources, file, line, values }) => {
  const name = values['command']!;
  const pattern = new RegExp(String.raw`\\${name}(?![A-Za-z@])`, 'g');
  const uses = sources.flatMap((source) => {
    const code = maskComments(source.text);
    return [...code.matchAll(pattern)].map(({ index }) => ({ source, code, index }));
  });
  const isReported = ({ source, index }: (typeof uses)[number]) =>
    source.file === file && lineAt(source.text, index) === line;
  const use =
    uses.find(isReported) ??
    // Asking whether the command exists is no mistake.
    uses.find(({ code, index }) => !/\\if(?:x|defined)[ \t]*$/.test(code.slice(0, index)));
  if (use) {
    const { source, code, index } = use;
    const range = pdftexSetting(code, index, name);
    return {
      file: source.file,
      line: lineAt(source.text, index),
      fix: range ? fixOf(REMOVE_LINE, [removalOf(source.text, range)]) : undefined,
    };
  }
  if (name !== 'pdfglyphtounicode') return {};
  for (const source of sources) {
    const [input] = maskComments(source.text).matchAll(GLYPHS);
    if (!input) continue;
    const range = { from: input.index, to: input.index + input[0].length };
    const fix = fixOf(REMOVE_LINE, [removalOf(source.text, range)]);
    return { file: source.file, line: lineAt(source.text, range.from), fix };
  }
  return {};
};
const REMOVE_LINE = 'Remove it';

/** The option [pdftex] of a package, which makes it use commands of pdfTeX. */
const pdftexOption: PlaceFinder = ({ sources }) => {
  const names = /^(?:usepackage|RequirePackage|documentclass|PassOptionsToPackage)$/;
  for (const found of findInSources(sources, names)) {
    const { source, command } = found;
    const change = optionRemoval(source.text, command, 'pdftex');
    if (!change) continue;
    return placeOf(found, fixOf('Remove the option', [editOf(source.text, command, [change])]));
  }
  return null;
};

/** \DocumentMetadata, with its settings on any number of lines. */
const documentMetadata: PlaceFinder = ({ sources }) => {
  const found = findInSources(sources, /^DocumentMetadata$/)[0];
  if (!found) return {};
  const { source, command } = found;
  return placeOf(found, command.args[0] && fixOf(REMOVE_LINE, [removalOf(source.text, command)]));
};

/** The line that loads minted. */
const minted: PlaceFinder = ({ sources }) => {
  const load = findPackages(sources, /^minted$/)[0];
  return load ? placeOf(load) : {};
};

/** The line that chooses the class. */
const documentClass: PlaceFinder = ({ sources }) => {
  const found = findInSources(sources, /^documentclass$/)[0];
  return found ? placeOf(found) : {};
};

/**
 * The line that chooses a font. Without it, LaTeX uses its default font. A command such as
 * \newfontfamily also creates a new command, so removing it would only cause the next error.
 */
const font: PlaceFinder = ({ sources, values }) => {
  const name = values['font']!;
  const names = /^(?:set[a-z]+font|(?:new|renew|provide)fontf(?:amily|ace)|fontspec|babelfont)$/;
  const uses = findInSources(sources, names).filter(({ source, command }) =>
    // For a file, the message leaves out the ending.
    maskComments(codeAt(source.text, command))
      .split(/[{},=[\]]/)
      .some((part) => {
        const text = part.trim();
        return text === name || text.replace(/\.(?:otf|ttf|ttc)$/i, '') === name;
      }),
  );
  const found = uses[0];
  if (!found) return {};
  const { source, command } = found;
  const isMain = /^set(?:main|roman|sans|mono|math)font$/.test(command.name);
  return placeOf(
    found,
    isMain ? fixOf('Use the default font', [removalOf(source.text, command)]) : undefined,
  );
};

/** A link in the list of references that needs the package url, which natbib does not load. */
const linkInReferences: PlaceFinder = ({ sources }) => {
  // hyperref loads url. Then the mistake must be another one.
  if (findPackages(sources, /^(?:url|hyperref|xurl)$/).length > 0) return null;
  const main = sources[0];
  const found = main && findInSources([main], /^documentclass$/)[0];
  if (!found) return null;
  const end = preambleOf(main.text)?.to ?? main.text.length;
  const change = loadPackage(main.text.slice(0, end), 'url');
  if (!change) return null;
  const part = { from: found.command.from, to: Math.max(found.command.to, change.to) };
  return placeOf(found, fixOf('Add the package url', [editOf(main.text, part, [change])]));
};

/** All searches, by the name that the rules use. */
export const PLACES = {
  biblatex,
  'biblatex-style': biblatexStyle,
  'document-class': documentClass,
  'document-metadata': documentMetadata,
  font,
  'link-in-references': linkInReferences,
  minted,
  'pdftex-line': pdftexLine,
  'pdftex-option': pdftexOption,
} satisfies Record<string, PlaceFinder>;

/** Name of a search. */
export type PlaceName = keyof typeof PLACES;
