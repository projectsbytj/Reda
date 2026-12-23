/**
 * Reads lists of references, to show their sources with author and title.
 */

import { findCommands, groupEnd } from '../latex/commands.ts';
import { visibleText } from '../latex/visibleText.ts';
import type { BibliographyEntry } from '../project/documentInfo.ts';

const NOT_SOURCES = /^(?:comment|string|preamble)$/i;

/** Turns the value of a field into plain text. */
const plain = (code: string) => visibleText(code.replace(/\s+/g, ' ')).replace(/[{}]/g, '').trim();

/** Reads a .bib file. An entry with a mistake is left out, and the others are still found. */
export function readBibliography(text: string): BibliographyEntry[] {
  const entries: BibliographyEntry[] = [];
  for (const match of text.matchAll(/^[ \t]*@(\w+)\s*[{(]\s*([^,\s{}()]+)\s*,/gm)) {
    if (NOT_SOURCES.test(match[1]!)) continue;
    const start = match.index + match[0].length;
    const next = /^[ \t]*@\w+\s*[{(]/m.exec(text.slice(start));
    const fields = readFields(text.slice(start, next ? start + next.index : undefined));
    entries.push({
      key: match[2]!,
      author: plain(fields.get('author') ?? fields.get('editor') ?? '').replace(/ and /g, '; '),
      title: plain(fields.get('title') ?? ''),
      year: plain(fields.get('year') ?? fields.get('date') ?? '').slice(0, 4),
    });
  }
  return entries;
}

function readFields(body: string): Map<string, string> {
  const fields = new Map<string, string>();
  const name = /\s*,?\s*([\w-]+)\s*=\s*/y;
  for (let match = name.exec(body); match; match = name.exec(body)) {
    const from = name.lastIndex;
    const open = body[from];
    let end: number | null;
    if (open === '{') end = groupEnd(body, from + 1);
    else if (open === '"') end = closingQuote(body, from + 1);
    else end = from + /^[^,\n}]*/.exec(body.slice(from))![0].length;
    if (end === null) break;
    const isBare = open !== '{' && open !== '"';
    fields.set(match[1]!.toLowerCase(), body.slice(from + (isBare ? 0 : 1), end));
    name.lastIndex = end + (isBare ? 0 : 1);
  }
  return fields;
}

/** Finds the quote that ends a value. Quotes inside braces belong to the value. */
function closingQuote(text: string, from: number): number | null {
  let depth = 0;
  for (let at = from; at < text.length; at++) {
    if (text[at] === '\\') at++;
    else if (text[at] === '{') depth++;
    else if (text[at] === '}') depth--;
    else if (text[at] === '"' && depth === 0) return at;
  }
  return null;
}

/** Reads a list that is written by hand in the document, with \bibitem. */
export function readBibitems(text: string): BibliographyEntry[] {
  const items = findCommands(text, /^bibitem$/);
  return items.flatMap(({ args, to }, index) => {
    const [key] = args;
    if (!key) return [];
    const end = /\\end\s*\{thebibliography\}/.exec(text.slice(to));
    const limit = items[index + 1]?.from ?? (end ? to + end.index : text.length);
    const title = plain(text.slice(to, limit));
    return [{ key: text.slice(key.from, key.to).trim(), author: '', title, year: '' }];
  });
}
