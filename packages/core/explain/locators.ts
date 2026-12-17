/**
 * Finds the line that really needs fixing.
 *
 * LaTeX reports the line where it noticed a problem, which can be far below the mistake.
 * An unclosed brace, for example, is often only noticed at the end of the file. Each
 * function here searches the document text for the mistake itself. Lines count from 1.
 */

/** What a search can use. */
export interface LocatorInput {
  /** The lines of the document. */
  lines: string[];
  /** The line that LaTeX reported, or null if it gave none. */
  reported: number | null;
  /** Values found by the rule's patterns, e.g. { command: "begn" }. */
  values: Readonly<Record<string, string>>;
}

/** Returns a better line, or null to keep the reported one. */
type Locator = (input: LocatorInput) => number | null;

/** Removes a comment: an unescaped % and everything after it. */
function withoutComment(line: string): string {
  return line.replace(/(?<!\\)((?:\\\\)*)%.*$/, '$1');
}

/** The \begin that the message itself mentions. */
const begin: Locator = ({ values }) => Number(values['begin']) || null;

/**
 * An unknown command inside a macro: LaTeX reports where the macro is used, but the
 * mistake is where the macro is defined.
 */
const command: Locator = ({ lines, reported, values }) => {
  const name = values['command'];
  if (!name) return null;
  // The name must end there, so \em does not match \emph.
  const pattern = new RegExp(String.raw`\\${name}(?![A-Za-z@])`);
  if (reported && pattern.test(lines[reported - 1] ?? '')) return null;
  const index = lines.findIndex((line) => pattern.test(withoutComment(line)));
  return index === -1 ? null : index + 1;
};

/** The first { that still has no partner at the end of the part LaTeX has read. */
const unclosedBrace: Locator = ({ lines, reported }) => {
  const open: number[] = [];
  for (const [index, line] of lines.slice(0, reported ?? lines.length).entries()) {
    // Escaped braces \{ and \} are ordinary characters.
    const braces = withoutComment(line).replace(/\\[\\{}]/g, '');
    for (const [brace] of braces.matchAll(/[{}]/g)) {
      if (brace === '{') open.push(index + 1);
      else open.pop();
    }
  }
  return open[0] ?? null;
};

/** The line with a $ that has no partner, in the paragraph above the reported line. */
const unclosedMath: Locator = ({ lines, reported }) => {
  if (!reported) return null;
  let first = reported - 1;
  while (first > 1 && lines[first - 2]!.trim() !== '') first -= 1;

  let openedOn: number | null = null;
  for (let number = first; number < reported; number++) {
    const text = withoutComment(lines[number - 1] ?? '').replace(/\\[\\$]/g, '');
    // $$ opens or closes displayed math, so it counts as one sign.
    const signs = text.match(/\$\$?/g)?.length ?? 0;
    if (signs % 2 === 1) openedOn = openedOn === null ? number : null;
  }
  return openedOn;
};

/** The line that loads the package or class named in the message. */
const packageLoad: Locator = ({ lines, values }) => {
  const load =
    /\\(?:usepackage|RequirePackage|documentclass|LoadClass)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g;
  const index = lines.findIndex((line) =>
    [...withoutComment(line).matchAll(load)].some((match) =>
      // One \usepackage can load several packages, separated by commas.
      match[1]!.split(',').some((loaded) => loaded.trim() === values['name']),
    ),
  );
  return index === -1 ? null : index + 1;
};

/** The first text in the list, which LaTeX only complains about later. */
const listText: Locator = ({ lines, reported }) => {
  if (!reported) return null;
  let start = reported - 1;
  while (start > 0 && !lines[start - 1]!.includes('\\begin{')) start -= 1;
  if (start === 0) return null;
  for (let number = start + 1; number < reported; number++) {
    if (withoutComment(lines[number - 1]!).trim() !== '') return number;
  }
  return null;
};

/** All searches, by the name that the rules use. */
export const LOCATORS = {
  begin,
  command,
  'unclosed-brace': unclosedBrace,
  'unclosed-math': unclosedMath,
  package: packageLoad,
  'list-text': listText,
} satisfies Record<string, Locator>;

/** Name of a search. */
export type LocatorName = keyof typeof LOCATORS;
