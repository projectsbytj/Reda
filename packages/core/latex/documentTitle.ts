/**
 * Reads and fills in the title and the author of a document.
 */

import type { Range } from './scanLatex.ts';
import { escapeText } from './visualEdits.ts';

/** What the built-in templates contain where the title and the name of the user belong. */
export const TITLE_PLACEHOLDER = 'Document Title';
export const AUTHOR_PLACEHOLDER = 'Your Name';

/** What the user typed for a new document. An empty text leaves the example text there. */
export interface DocumentDetails {
  title: string;
  author: string;
}

/**
 * Finds the argument of a command such as \title{...}, outside comments.
 *
 * @returns The part between the braces, or null if the command is not there.
 */
export function findArgument(text: string, command: string): Range | null {
  const pattern = new RegExp(`\\\\${command}\\s*(?:\\[[^\\]]*\\]\\s*)?\\{`, 'g');
  for (const match of text.matchAll(pattern)) {
    const lineStart = text.lastIndexOf('\n', match.index - 1) + 1;
    // "\\title" is a line break followed by a word, and "%" starts a comment.
    if (/(?<!\\)(?:\\\\)*%/.test(text.slice(lineStart, match.index))) continue;
    if (/(?<!\\)(?:\\\\)*\\$/.test(text.slice(lineStart, match.index))) continue;
    const from = match.index + match[0].length;
    const to = closingBrace(text, from);
    if (to !== null) return { from, to };
  }
  return null;
}

/** Finds the "}" that ends the group whose contents start at a position. */
function closingBrace(text: string, from: number): number | null {
  let open = 1;
  for (let i = from; i < text.length; i++) {
    const char = text[i];
    if (char === '\\') i++;
    else if (char === '%') {
      const end = text.indexOf('\n', i);
      if (end === -1) return null;
      i = end;
    } else if (char === '{') open++;
    else if (char === '}' && --open === 0) return i;
  }
  return null;
}

/** Writes the title and the author into the text of a template. */
export function fillTemplate(text: string, { title, author }: DocumentDetails): string {
  const fill = (source: string, value: string, command: string, placeholder: string): string => {
    const latex = escapeText(value.replace(/\s+/g, ' ').trim());
    if (!latex) return source;
    // A template of the user has its own example text, so the command decides there.
    const place = findArgument(source, command);
    const filled = place ? source.slice(0, place.from) + latex + source.slice(place.to) : source;
    return filled.replaceAll(placeholder, () => latex);
  };
  return fill(fill(text, title, 'title', TITLE_PLACEHOLDER), author, 'author', AUTHOR_PLACEHOLDER);
}

/** Returns the title of a document as plain text, or null if it has none. */
export function documentTitle(text: string): string | null {
  const place = findArgument(text, 'title');
  if (!place) return null;
  const title = text
    .slice(place.from, place.to)
    .replace(/(?<!\\)%.*$/gm, '')
    .replace(/\\\\(?:\[[^\]]*\])?/g, ' ')
    .replace(/\\([%&_#${}])/g, '$1')
    // \textbf{Beams} becomes Beams, and \large disappears.
    .replace(/\\[a-zA-Z]+\*?\s*/g, '')
    .replace(/(?<!\\)[{}$]/g, '')
    .replaceAll('~', ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return title || null;
}

/** Names that Windows keeps for devices; a file with such a name cannot be used there. */
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;

/** Turns a title into a name for a file or folder that works on every system. */
export function fileNameFor(title: string, fallback: string): string {
  const name = title
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    // Reda hides folders that start with a dot, and Windows removes dots at the end.
    .replace(/^[. ]+|[. ]+$/g, '');
  return !name || RESERVED.test(name) ? fallback : name;
}
