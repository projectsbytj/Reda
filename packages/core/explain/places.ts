/**
 * Finds the real place of a problem in all files of a document, together with its fix.
 *
 * The searches in locators.ts only look at the file that LaTeX names. Here LaTeX names a file
 * of a package, or no file at all, or the fix has to change more than one line.
 */

import type { QuickFix } from '../diagnostics/diagnostic.ts';
import { findCommands, type Command } from '../latex/commands.ts';
import { optionsIn } from '../latex/documentSettings.ts';
import type { TextChange } from '../latex/visualEdits.ts';
import { codeAt, editOf, fixOf, lineAt, maskComments, type SourceFile } from './fixes.ts';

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
export const placeOf = ({ source, command }: Found, fix?: QuickFix): Place => ({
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

/** All searches, by the name that the rules use. */
export const PLACES = {
  biblatex,
  'biblatex-style': biblatexStyle,
} satisfies Record<string, PlaceFinder>;

/** Name of a search. */
export type PlaceName = keyof typeof PLACES;
