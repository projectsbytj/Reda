/**
 * Writes a source as a BibTeX entry.
 *
 * doi.org also offers finished BibTeX, but its quality depends on the publisher: special
 * characters are often not escaped, which stops the whole bibliography. Reda therefore asks
 * for the plain facts (the format is called CSL JSON) and writes the entry itself.
 */

import { escapeText } from '../latex/visualEdits.ts';

/** The facts about a source. They come from the internet, so nothing is certain. */
export type SourceFacts = Record<string, unknown>;

/** A person or organisation. */
interface Name {
  family: string;
  given: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Returns a fact as plain text; empty if it is missing. */
function textOf(value: unknown): string {
  const first: unknown = Array.isArray(value) ? value[0] : value;
  if (typeof first !== 'string' && typeof first !== 'number') return '';
  return (
    String(first)
      // Titles can contain HTML, for example for italic names or subscripts.
      .replace(/<\/?[a-z][^<>]*>/gi, '')
      .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, decimal, hex, name) => {
        if (name) return ENTITIES[String(name).toLowerCase()] ?? all;
        const code = decimal ? Number(decimal) : parseInt(String(hex), 16);
        return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
      })
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** Writes text for a field. BibTeX counts braces, so a single one would break the file. */
const latexOf = (value: unknown) => escapeText(textOf(value).replace(/[{}]/g, ''));

/** Some old records have names in capitals only: WATSON becomes Watson. */
const withoutShouting = (name: string) =>
  name.length > 3 && name === name.toUpperCase()
    ? name.toLowerCase().replace(/(?<!\p{L})\p{L}/gu, (letter) => letter.toUpperCase())
    : name;

/** Reads the people of a role, such as "author". */
function namesOf(value: unknown): Name[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown): Name[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const facts = entry as Record<string, unknown>;
    const particle = textOf(facts['non-dropping-particle']);
    const family = textOf(facts['family']) || textOf(facts['literal']) || textOf(facts['name']);
    if (!family) return [];
    return [
      {
        family: `${particle} ${withoutShouting(family)}`.trim(),
        given: textOf(facts['given']),
      },
    ];
  });
}

/** Writes names the way BibTeX needs them. */
function writeNames(names: readonly Name[]): string {
  return (
    names
      // Braces keep an organisation together; without them its last word is the surname.
      .map(({ family, given }) =>
        given ? `${latexOf(family)}, ${latexOf(given)}` : `{${latexOf(family)}}`,
      )
      .join(' and ')
  );
}

/** Returns the year of publication, or an empty text. */
function yearOf(facts: SourceFacts): string {
  for (const field of ['issued', 'published', 'created']) {
    const parts = (facts[field] as { 'date-parts'?: unknown } | null | undefined)?.['date-parts'];
    const year = textOf(Array.isArray(parts) ? parts[0] : null);
    if (/^\d{3,4}$/.test(year)) return year;
  }
  return '';
}

/** How each type of source is called in BibTeX, and where the publisher goes. */
function kindOf(facts: SourceFacts): { kind: string; container?: string; publisher: string } {
  const type = textOf(facts['type']);
  if (/^(?:article-journal|journal-article|article-magazine)$/.test(type)) {
    return { kind: 'article', container: 'journal', publisher: 'publisher' };
  }
  if (/^(?:paper-conference|proceedings-article)$/.test(type)) {
    return { kind: 'inproceedings', container: 'booktitle', publisher: 'publisher' };
  }
  if (/^(?:book|monograph|edited-book|reference-book)$/.test(type)) {
    return { kind: 'book', container: 'series', publisher: 'publisher' };
  }
  if (/^(?:thesis|dissertation)$/.test(type)) return { kind: 'phdthesis', publisher: 'school' };
  if (/^report/.test(type)) return { kind: 'techreport', publisher: 'institution' };
  // Publishers give chapters many types, even "other". The book around it is what counts.
  if (textOf(facts['container-title'])) {
    return { kind: 'incollection', container: 'booktitle', publisher: 'publisher' };
  }
  return { kind: 'misc', publisher: 'howpublished' };
}

/** Suggests a key such as "watson1953". */
export function suggestKey(facts: SourceFacts): string {
  const [first] = [...namesOf(facts['author']), ...namesOf(facts['editor'])];
  const plain = (text: string) =>
    text
      .normalize('NFKD')
      .replace(/[^a-zA-Z ]/g, '')
      .toLowerCase();
  // An organisation or a title can be long; its first real word is enough.
  const word = (text: string) =>
    plain(text)
      .split(' ')
      .find((part) => part.length > 3) ?? '';
  const name = first?.given ? plain(first.family).replaceAll(' ', '') : word(first?.family ?? '');
  return `${name || word(textOf(facts['title'])) || 'source'}${yearOf(facts)}`;
}

/** Writes the complete entry, with a line break at the end. */
export function writeBibEntry(facts: SourceFacts, key: string, doi: string): string {
  const { kind, container, publisher } = kindOf(facts);
  const authors = namesOf(facts['author']);
  const title = latexOf(facts['title']);
  const page = textOf(facts['page']) || textOf(facts['article-number']);
  const fields: [string, string][] = [
    ['author', writeNames(authors)],
    // BibTeX can only sort and show a book by its editors if it has no author.
    ['editor', authors.length === 0 || kind !== 'book' ? writeNames(namesOf(facts['editor'])) : ''],
    // The second braces keep the capitals, which many bibliography styles remove.
    ['title', title && `{${title}}`],
    [container ?? '', container ? latexOf(facts['container-title']) : ''],
    ['volume', latexOf(facts['volume'])],
    ['number', latexOf(facts['issue'])],
    ['pages', escapeText(page.replace(/[{}]/g, '').replace(/\s*[-–—]+\s*/g, '--'))],
    [publisher, latexOf(facts['publisher'])],
    ['year', yearOf(facts)],
    ['doi', doi.replace(/[{}]/g, '')],
  ];
  const lines = fields
    .filter(([, value]) => value)
    .map(([name, value]) => `  ${name} = {${value}},`);
  return [`@${kind}{${key},`, ...lines, '}', ''].join('\n');
}
