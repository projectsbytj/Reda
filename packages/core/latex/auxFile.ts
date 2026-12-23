/**
 * Reads the .aux file, in which LaTeX writes the numbers of labels and sources.
 */

import { groupEnd } from './commands.ts';

export interface AuxFacts {
  labels: Record<string, string>;
  citations: Record<string, string>;
  /** Other .aux files that belong to it, one for each \include. */
  inputs: string[];
}

/** Returns the contents of the groups {...}{...} that start at a position. */
function groupsAt(text: string, from: number): string[] {
  const groups: string[] = [];
  let at = from;
  while (text[at] === '{') {
    const end = groupEnd(text, at + 1);
    if (end === null) break;
    groups.push(text.slice(at + 1, end));
    at = end + 1;
  }
  return groups;
}

/** Removes the commands from a printed number, for example of \textit{a}. */
const plain = (code: string) =>
  code
    .replace(/\\[a-zA-Z@]+\s*/g, '')
    .replace(/[{}]/g, '')
    .replaceAll('~', ' ')
    .trim();

/**
 * Reads the file. Lines that Reda does not know are ignored.
 *
 * @param usesNumbers True if the package natbib prints numbers instead of names and years.
 */
export function readAux(text: string, usesNumbers = false): AuxFacts {
  const facts: AuxFacts = { labels: {}, citations: {}, inputs: [] };
  for (const match of text.matchAll(/^\\(newlabel|bibcite|@input)(?=\{)/gm)) {
    const [first = '', second = ''] = groupsAt(text, match.index + match[0].length);
    if (match[1] === '@input') facts.inputs.push(first);
    else if (match[1] === 'newlabel') {
      // Some packages add labels of their own with "@" in the name.
      if (!first.includes('@')) facts.labels[first] = plain(groupsAt(second, 0)[0] ?? '');
    } else {
      // The package natbib writes {number}{year}{{authors}}{{all authors}}.
      const [number, year, authors] = groupsAt(second, 0);
      const names = plain(authors ?? '');
      facts.citations[first] =
        number === undefined
          ? plain(second)
          : names && !usesNumbers
            ? `${names}, ${plain(year ?? '')}`
            : number;
    }
  }
  return facts;
}
