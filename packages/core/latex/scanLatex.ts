/**
 * Finds the parts of a LaTeX text that the visual view draws as formatting.
 *
 * The result only holds positions in the text. The text itself is never converted, which
 * is why switching views cannot change a file. Everything the scanner does not know
 * becomes a "chip": a small block that shows the original code when clicked, so no
 * document is ever too unusual to open.
 */

import { readNotes, type WrittenNote } from './noteFormat.ts';
import { readTable, type TableNode } from './tableGrid.ts';

/** A part of the text, from a position up to but not including another. */
export interface Range {
  from: number;
  to: number;
}

export type TextStyle =
  'bold' | 'italic' | 'underline' | 'mono' | 'smallcaps' | 'raised' | 'lowered' | 'version';
export type ListName = 'itemize' | 'enumerate' | 'description';

/** Formatted text: the command around it is hidden, the inner part stays visible. */
export interface StyleNode extends Range {
  kind: 'style';
  style: TextStyle;
  inner: Range;
}

export interface HeadingNode extends Range {
  kind: 'heading';
  /** 0 for \part and \chapter, 1 for \section, 2 for \subsection and so on. */
  level: number;
  inner: Range;
}

/** One \item. The marker is the command with the spaces around it. */
export interface ListItem {
  marker: Range;
  /** Text of \item[...], or null. */
  label: string | null;
}

export interface ListNode extends Range {
  kind: 'list';
  name: ListName;
  begin: Range;
  end: Range;
  /** 1 for an outer list, 2 for a list inside it. */
  depth: number;
  items: ListItem[];
}

/** An environment whose contents are normal text, such as "center". */
export interface BlockNode extends Range {
  kind: 'block';
  name: string;
  begin: Range;
  end: Range;
}

export interface MathNode extends Range {
  kind: 'math';
  display: boolean;
  /** Name of the environment, or null for $...$, \(...\), $$...$$ and \[...\]. */
  environment: string | null;
  /** The formula without the marks around it. */
  body: Range;
}

/** A short command that stands for a character, such as \% or ---. */
export interface SymbolNode extends Range {
  kind: 'symbol';
  text: string;
}

/** Code that is shown as a small block with a name. */
export interface ChipNode extends Range {
  kind: 'chip';
  label: string;
  /** References and citations look lighter than other code. */
  tone: 'reference' | 'code';
}

export interface CommentNode extends Range {
  kind: 'comment';
  /** True for a note (see noteFormat.ts), which the visual view shows as a card. */
  isNote?: boolean;
}

/** One option of \includegraphics, such as width=0.8\linewidth. Its range has no commas. */
export interface ImageOption extends Range {
  key: string;
  value: string;
  /** Where the value starts. */
  valueFrom: number;
}

/**
 * A figure with one image, simple enough to show as a picture with its caption.
 *
 * Only figures whose picture looks the same in the PDF become one. Every other figure, for
 * example with a cropped image or with several, stays a chip.
 */
export interface FigureNode extends Range {
  kind: 'figure';
  /** True for figure*, which is as wide as both columns of the page. */
  isWide: boolean;
  isCentered: boolean;
  /** Where the placement is or would be, directly after \begin{figure}. */
  placement: Range;
  image: Range & {
    /** The options in [...], without the brackets. Null if there are none. */
    optionList: Range | null;
    options: ImageOption[];
    /** Where the options would go if there are none: after \includegraphics. */
    optionsAt: number;
    /** The name of the file, without the braces. */
    path: Range;
  };
  /** The text of the caption, which is the only part that stays visible. */
  caption: Range | null;
}

/** Everything up to \begin{document}, or from \end{document} to the end of the file. */
export interface FrameNode extends Range {
  kind: 'frame';
  part: 'start' | 'end';
}

export type LatexNode =
  | StyleNode
  | HeadingNode
  | ListNode
  | BlockNode
  | MathNode
  | SymbolNode
  | ChipNode
  | CommentNode
  | FigureNode
  | TableNode
  | FrameNode;

const STYLES = new Map<string, TextStyle>([
  ['textbf', 'bold'],
  ['textit', 'italic'],
  ['emph', 'italic'],
  ['underline', 'underline'],
  ['texttt', 'mono'],
  ['textsc', 'smallcaps'],
  ['textsuperscript', 'raised'],
  ['textsubscript', 'lowered'],
]);

const HEADINGS = new Map([
  ['part', 0],
  ['chapter', 0],
  ['section', 1],
  ['subsection', 2],
  ['subsubsection', 3],
  ['paragraph', 4],
  ['subparagraph', 5],
]);

const LISTS = new Set(['itemize', 'enumerate', 'description']);
const TEXT_BLOCKS = new Set([
  'abstract',
  'center',
  'flushleft',
  'flushright',
  'quote',
  'quotation',
]);
const MATH = new Set([
  'math',
  'displaymath',
  'equation',
  'align',
  'gather',
  'multline',
  'eqnarray',
  'flalign',
  'alignat',
]);
/** Environments whose contents are not LaTeX, so nothing in them may be interpreted. */
const VERBATIM = new Set([
  'verbatim',
  'Verbatim',
  'lstlisting',
  'minted',
  'comment',
  'filecontents',
]);

/** Names for common environments, for people who do not know the LaTeX word. */
const ENVIRONMENT_LABELS = new Map([
  ['figure', 'Figure'],
  ['table', 'Table'],
  ['tabular', 'Table'],
  ['tabularx', 'Table'],
  ['longtable', 'Table'],
  ['tikzpicture', 'TikZ drawing'],
  ['axis', 'Plot'],
  ['verbatim', 'Code'],
  ['lstlisting', 'Code'],
  ['minted', 'Code'],
  ['thebibliography', 'Bibliography'],
]);

/** Names for common commands without visible text. */
const COMMAND_LABELS = new Map([
  ['maketitle', 'Title'],
  ['today', "Today's date"],
  ['tableofcontents', 'Table of contents'],
  ['listoffigures', 'List of figures'],
  ['listoftables', 'List of tables'],
  ['printbibliography', 'Bibliography'],
  ['newpage', 'Page break'],
  ['clearpage', 'Page break'],
  ['pagebreak', 'Page break'],
  ['appendix', 'Appendix'],
]);

/** Commands that stand for a character. */
const COMMAND_SYMBOLS = new Map([
  ['ldots', '…'],
  ['dots', '…'],
  ['textellipsis', '…'],
  ['textbackslash', '\\'],
  ['textasciitilde', '~'],
  ['textasciicircum', '^'],
  ['textdegree', '°'],
  ['textendash', '–'],
  ['textemdash', '—'],
  ['textquotedbl', '"'],
  ['LaTeX', 'LaTeX'],
  ['TeX', 'TeX'],
  ['aa', 'å'],
  ['AA', 'Å'],
  ['ae', 'æ'],
  ['AE', 'Æ'],
  ['oe', 'œ'],
  ['OE', 'Œ'],
  ['o', 'ø'],
  ['O', 'Ø'],
  ['l', 'ł'],
  ['L', 'Ł'],
  ['ss', 'ß'],
  ['S', '§'],
  ['P', '¶'],
  ['copyright', '©'],
  ['pounds', '£'],
  ['quad', '\u2003'],
  ['qquad', '\u2003\u2003'],
]);

/** Accent commands such as \"o, with the Unicode character that adds the accent. */
const ACCENTS = new Map([
  ['"', '\u0308'],
  ["'", '\u0301'],
  ['`', '\u0300'],
  ['^', '\u0302'],
  ['~', '\u0303'],
  ['=', '\u0304'],
  ['.', '\u0307'],
]);

/** The same for the accents whose command is a letter, such as \v{c}. */
const LETTER_ACCENTS = new Map([
  ['u', '\u0306'],
  ['r', '\u030a'],
  ['H', '\u030b'],
  ['v', '\u030c'],
  ['c', '\u0327'],
  ['k', '\u0328'],
]);

/**
 * Options of \includegraphics that only change the size. With any other, such as "trim" or
 * "angle", the picture in the PDF would look different from the file.
 */
const SIZE_OPTIONS = new Set(['width', 'height', 'scale', 'keepaspectratio', 'alt']);

/** Code that LaTeX does not allow in a caption, or that needs more than one line. */
const NOT_IN_CAPTION = /\n[ \t]*\n|\\(?:begin|end|item|par|includegraphics|caption)\b|\\\[|\$\$/;

const REFERENCE = /^(?:eq|auto|page|name|c|C|v)?ref\*?$/;
const CITATION = /^[a-zA-Z]*cite[a-zA-Z]*\*?$/;

/** The last results. One key asks for the same text several times, before and after the edit. */
const recent: { text: string; nodes: LatexNode[] }[] = [];
const KEPT_RESULTS = 4;

/** Finds all parts of a document, in the order in which they start. Do not change the result. */
export function scanLatex(text: string): LatexNode[] {
  const known = recent.find((entry) => entry.text === text);
  if (known) return known.nodes;
  const nodes = scanText(text);
  recent.unshift({ text, nodes });
  recent.length = Math.min(recent.length, KEPT_RESULTS);
  return nodes;
}

function scanText(text: string): LatexNode[] {
  const notes = readNotes(text);
  if (notes.length === 0) return new Scanner(text).scanDocument();

  // LaTeX does not see the notes, so the text is read without them. A comment before the first
  // item of a list, for example, would otherwise make the list look unusual.
  const bare = withoutLines(text, notes);
  const nodes = new Scanner(bare.text).scanDocument();
  const isWithin = (position: number) =>
    nodes.some((node) => isWhole(node) && node.from < position && position < node.to);
  const free = notes.filter((note, index) => {
    // Without a line break behind it, the next letter would become part of the note.
    return note.to < text.length && !isWithin(bare.places[index]!);
  });
  // One in the middle of a figure, for example, stays a comment of the figure.
  if (free.length === notes.length) return withNotes(nodes, notes, bare);
  const partly = withoutLines(text, free);
  return withNotes(new Scanner(partly.text).scanDocument(), free, partly);
}

/** Parts whose code belongs together, so that a comment inside is their own business. */
const isWhole = (node: LatexNode) => node.kind !== 'list' && node.kind !== 'block';

/** A text without the lines of its notes. */
export interface BareText {
  text: string;
  /** Where each note was, in the text without them. */
  places: number[];
  /** Turns a position of the complete text into one without the notes. */
  toBare: (position: number) => number;
  /**
   * The other way round.
   *
   * @param side Where a position between two lines goes if there is a note: before or after it.
   */
  toFull: (position: number, side: 'before' | 'after') => number;
}

/** Removes complete lines from a text, and remembers where they were. */
export function withoutLines(text: string, notes: readonly Range[]): BareText {
  let bare = '';
  let at = 0;
  const places: number[] = [];
  /** How many characters are missing up to and including each note. */
  const missing: number[] = [];
  let sum = 0;
  for (const { from, to } of notes) {
    const end = Math.min(to + 1, text.length);
    bare += text.slice(at, from);
    places.push(bare.length);
    sum += end - from;
    missing.push(sum);
    at = end;
  }
  bare += text.slice(at);
  return {
    text: bare,
    places,
    toBare: (position) => {
      let removed = 0;
      for (const [index, { from }] of notes.entries()) {
        if (from >= position) break;
        removed = Math.min(missing[index]!, (missing[index - 1] ?? 0) + position - from);
      }
      return position - removed;
    },
    toFull: (position, side) => {
      let index = places.length;
      while (
        index > 0 &&
        (side === 'after' ? places[index - 1]! > position : places[index - 1]! >= position)
      )
        index--;
      return position + (missing[index - 1] ?? 0);
    },
  };
}

/** The numbers in a node that are positions; others are for example the level of a heading. */
const POSITIONS = new Set(['from', 'to', 'optionsAt', 'valueFrom', 'gridFrom']);

/** Moves nodes to their places in the text with the notes, and adds the notes. */
function withNotes(
  nodes: readonly LatexNode[],
  notes: readonly WrittenNote[],
  { places, toFull }: BareText,
): LatexNode[] {
  const first = places[0] ?? Infinity;
  const move = <T>(value: T): T => {
    if (Array.isArray(value)) return value.map(move) as T;
    if (typeof value !== 'object' || value === null) return value;
    const moved = Object.fromEntries(
      Object.entries(value).map(([key, entry]: [string, unknown]) => [
        key,
        typeof entry === 'number' && POSITIONS.has(key)
          ? toFull(entry, key === 'to' ? 'before' : 'after')
          : move(entry),
      ]),
    ) as T & Partial<Range>;
    // An empty part, such as the settings of a figure without any, has only one place.
    if (moved.to !== undefined && moved.from! > moved.to) moved.to = moved.from!;
    return moved;
  };
  const result = nodes.map((node) => (node.to < first ? node : move(node)));
  for (const { from, to } of notes) {
    const index = result.findIndex((node) => node.from >= from);
    result.splice(index === -1 ? result.length : index, 0, {
      kind: 'comment',
      from,
      to,
      isNote: true,
    });
  }
  return result;
}

class Scanner {
  readonly #text: string;
  /** The version whose lines are being read; see versions.ts. */
  #version: string | null = null;
  readonly #nodes: LatexNode[] = [];

  constructor(text: string) {
    this.#text = text;
  }

  scanDocument(): LatexNode[] {
    const text = this.#text;
    const begin = /^[^%\n]*?\\begin\s*\{document\}/m.exec(text);
    let from = 0;
    let to = text.length;
    let ending: FrameNode | null = null;
    if (begin) {
      from = begin.index + begin[0].length;
      this.#nodes.push({ kind: 'frame', part: 'start', from: 0, to: from });
      const end = /^[^%\n]*?(\\end\s*\{document\})/m.exec(text.slice(from));
      if (end?.[1]) {
        to = from + end.index + end[0].length - end[1].length;
        ending = { kind: 'frame', part: 'end', from: to, to: text.length };
      }
    } else if (/^[ \t]*\\documentclass\b/m.test(text)) {
      // Only settings so far: there is no text to format yet.
      return [{ kind: 'frame', part: 'start', from: 0, to }];
    }
    this.#scan(from, to, null, 0);
    if (ending) this.#nodes.push(ending);
    return this.#nodes;
  }

  /**
   * Scans one part of the text.
   *
   * @param list The list this part belongs to directly; it collects the items.
   * @param depth How many lists are around this part.
   */
  #scan(from: number, to: number, list: ListNode | null, depth: number): void {
    // The last one is a bracket or star that would be an option of the command before it.
    const special = /[\\%$~]|---?|``|''|\{[[*]\}/g;
    let position = from;
    while (position < to) {
      special.lastIndex = position;
      const match = special.exec(this.#text);
      if (!match || match.index >= to) return;
      const start = match.index;
      const found = match[0];
      let next = start + found.length;
      if (found === '%') next = this.#comment(start, to);
      else if (found === '$') next = this.#dollarMath(start, to);
      else if (found === '\\') next = this.#command(start, to, list, depth);
      else if (found === '~') this.#symbol(start, next, '\u00a0');
      else if (found === '---') this.#symbol(start, next, '—');
      else if (found === '--') this.#symbol(start, next, '–');
      else if (found === '``') this.#symbol(start, next, '“');
      else if (found[0] === '{') this.#symbol(start, next, found[1]!);
      else this.#symbol(start, next, '”');
      position = Math.max(next, start + 1);
    }
  }

  #symbol(from: number, to: number, text: string): number {
    this.#nodes.push({ kind: 'symbol', from, to, text });
    return to;
  }

  #chip(from: number, to: number, label: string, tone: ChipNode['tone'] = 'code'): number {
    this.#nodes.push({ kind: 'chip', from, to, label, tone });
    return to;
  }

  #math(range: Range, body: Range, display: boolean, environment: string | null = null): number {
    this.#nodes.push({ kind: 'math', ...range, body, display, environment });
    return range.to;
  }

  #comment(from: number, limit: number): number {
    const to = Math.min(this.#lineEnd(from), limit);
    this.#nodes.push({ kind: 'comment', from, to });
    return to;
  }

  #dollarMath(from: number, limit: number): number {
    const mark = this.#text.startsWith('$$', from) ? '$$' : '$';
    const start = from + mark.length;
    for (let i = start; i < limit; i++) {
      const char = this.#text[i];
      if (char === '\\') i++;
      // A blank line ends a paragraph, and LaTeX does not allow math to go on after it.
      else if (char === '\n' && /^[ \t]*\n/.test(this.#text.slice(i + 1, i + 200))) break;
      else if (this.#text.startsWith(mark, i)) {
        const to = i + mark.length;
        return this.#math({ from, to }, { from: start, to: i }, mark === '$$');
      }
    }
    return start;
  }

  #command(from: number, limit: number, list: ListNode | null, depth: number): number {
    const name = /^[a-zA-Z@]+\*?/.exec(this.#text.slice(from + 1, from + 60))?.[0];
    if (!name) return this.#punctuationCommand(from, limit);
    const end = from + 1 + name.length;
    const plain = name.replace('*', '');

    if (name === 'begin') return this.#environment(from, limit, depth);
    if (name === 'item' && list) return this.#item(from, end, limit, list);
    if (name === 'verb' || name === 'verb*') {
      const close = this.#text.indexOf(this.#text[end] ?? '', end + 1);
      if (close === -1 || close > this.#lineEnd(end)) return this.#chip(from, end, '\\verb');
      return this.#chip(from, close + 1, this.#text.slice(end + 1, close));
    }

    if (name === 'ifversion' || name === 'onlyin') {
      const version = this.#group(end, limit, '{');
      const group = name === 'onlyin' && version && this.#group(version.to, limit, '{');
      if (group) {
        const inner = { from: group.from + 1, to: group.to - 1 };
        this.#nodes.push({ kind: 'style', style: 'version', from, to: group.to, inner });
        this.#scan(inner.from, inner.to, null, depth);
        return group.to;
      }
      if (version && name === 'ifversion') {
        this.#version = this.#text.slice(version.from + 1, version.to - 1);
        return this.#chip(from, version.to, `Only in ${this.#version}`);
      }
    }
    if (name === 'fi' && this.#version !== null) {
      const label = `End of the part for ${this.#version}`;
      this.#version = null;
      return this.#chip(from, end, label);
    }

    const symbol = COMMAND_SYMBOLS.get(name);
    if (symbol !== undefined) {
      return this.#symbol(from, this.#text.startsWith('{}', end) ? end + 2 : end, symbol);
    }

    const letterAccent = LETTER_ACCENTS.get(name);
    if (letterAccent) {
      const letter = /^\{\\?([a-zA-Z])\}/.exec(this.#text.slice(end, end + 5));
      if (letter) {
        const text = (letter[1]! + letterAccent).normalize('NFC');
        return this.#symbol(from, end + letter[0].length, text);
      }
    }

    const style = STYLES.get(name);
    const level = HEADINGS.get(plain);
    if (style || level !== undefined) {
      const optional = level === undefined ? null : this.#group(end, limit, '[');
      const group = this.#group(optional?.to ?? end, limit, '{');
      if (group) {
        const range = { from, to: group.to };
        const inner = { from: group.from + 1, to: group.to - 1 };
        if (style) this.#nodes.push({ kind: 'style', style, ...range, inner });
        else this.#nodes.push({ kind: 'heading', level: level!, ...range, inner });
        this.#scan(inner.from, inner.to, null, depth);
        return group.to;
      }
    }

    const { to, groups } = this.#arguments(end, limit);
    const last = groups.at(-1) ?? '';
    if (plain === 'label') return this.#chip(from, to, `label ${last}`, 'reference');
    if (REFERENCE.test(name)) return this.#chip(from, to, last, 'reference');
    if (CITATION.test(name)) {
      return this.#chip(
        from,
        to,
        `[${last
          .split(',')
          .map((key) => key.trim())
          .join(', ')}]`,
        'reference',
      );
    }
    if (plain === 'href' || plain === 'url') return this.#chip(from, to, last, 'reference');
    if (plain === 'footnote') return this.#chip(from, to, `note: ${shorten(last)}`, 'reference');
    if (plain === 'includegraphics') return this.#chip(from, to, `Image: ${last}`);
    if (plain === 'input' || plain === 'include') return this.#chip(from, to, `File: ${last}`);
    if (plain === 'bibliography') return this.#chip(from, to, `Bibliography: ${last}`);
    return this.#chip(from, to, COMMAND_LABELS.get(plain) ?? `\\${name}`);
  }

  /** Commands that consist of a backslash and one other character. */
  #punctuationCommand(from: number, limit: number): number {
    const char = this.#text[from + 1] ?? '';
    const to = Math.min(from + 2, limit);
    if (char === '(' || char === '[') {
      const close = this.#find(char === '(' ? '\\)' : '\\]', to, limit);
      if (close === -1) return this.#chip(from, to, `\\${char}`);
      return this.#math({ from, to: close + 2 }, { from: to, to: close }, char === '[');
    }
    if ('%&_#${}'.includes(char) && char) return this.#symbol(from, to, char);
    if (char === '\\') {
      return this.#symbol(from, this.#group(to, limit, '[')?.to ?? to, '↵');
    }
    if (', ;:!/-'.includes(char) && char) {
      return this.#symbol(from, to, '!/-'.includes(char) ? '' : '\u2009');
    }
    const accent = ACCENTS.get(char);
    if (accent) {
      const letter = /^(?:\{\\?([a-zA-Z])\}|\\?([a-zA-Z]))/.exec(this.#text.slice(to, to + 5));
      const base = letter?.[1] ?? letter?.[2];
      if (letter && base) {
        return this.#symbol(from, to + letter[0].length, (base + accent).normalize('NFC'));
      }
    }
    return this.#chip(from, to, `\\${char.trim()}`);
  }

  #item(from: number, end: number, limit: number, list: ListNode): number {
    const label = this.#group(end, limit, '[');
    let to = label?.to ?? end;
    while (to < limit && /[ \t]/.test(this.#text[to]!)) to++;
    // The spaces before it are only there to make the code readable.
    let start = from;
    while (/[ \t]/.test(this.#text[start - 1] ?? '')) start--;
    list.items.push({
      marker: { from: start, to },
      label: label && this.#text.slice(label.from + 1, label.to - 1),
    });
    return to;
  }

  #environment(from: number, limit: number, depth: number): number {
    const open = /^\\begin\s*\{([^{}\n]*)\}/.exec(this.#text.slice(from, from + 100));
    if (!open) return this.#chip(from, from + 6, '\\begin');
    const name = open[1]!;
    const plain = name.replace('*', '');
    const beginTo = from + open[0].length;
    const close = this.#environmentEnd(name, beginTo, limit);
    // Without its \end, the rest of the text is still shown normally.
    if (!close) return this.#chip(from, beginTo, `\\begin{${name}}`);
    const range = { from, to: close.to };

    if (MATH.has(plain)) {
      const columns = plain === 'alignat' ? this.#group(beginTo, limit, '{') : null;
      const body = { from: columns?.to ?? beginTo, to: close.from };
      return this.#math(range, body, plain !== 'math', name);
    }
    if (LISTS.has(name)) {
      const options = this.#group(beginTo, close.from, '[');
      const begin = { from, to: options?.to ?? beginTo };
      const list: ListNode = {
        kind: 'list',
        name: name as ListName,
        ...range,
        begin,
        end: close,
        depth: depth + 1,
        items: [],
      };
      this.#nodes.push(list);
      this.#scan(begin.to, close.from, list, depth + 1);
      // Nothing can be written between \begin and the first item, so it is hidden too.
      const first = list.items[0]?.marker.from;
      if (first !== undefined && this.#text.slice(begin.to, first).trim() === '') begin.to = first;
      return close.to;
    }
    if (TEXT_BLOCKS.has(name)) {
      const begin = { from, to: beginTo };
      this.#nodes.push({ kind: 'block', name, ...range, begin, end: close });
      this.#scan(beginTo, close.from, null, depth);
      return close.to;
    }
    if (plain === 'figure') {
      const figure = this.#figure({ from, to: beginTo }, close, name !== plain);
      if (figure) {
        this.#nodes.push(figure);
        if (figure.caption) this.#scan(figure.caption.from, figure.caption.to, null, depth);
        return figure.to;
      }
    }
    if (name === 'table' || name === 'tabular' || name === 'longtable') {
      const table = readTable(this.#text, name, from, beginTo, close);
      if (table) {
        this.#nodes.push(table);
        if (table.caption) this.#scan(table.caption.from, table.caption.to, null, depth);
        return table.to;
      }
    }
    return this.#chip(from, close.to, this.#environmentLabel(name, plain, beginTo, close.from));
  }

  /** Reads a figure. Returns null if it holds anything that a picture could not show. */
  #figure(begin: Range, end: Range, isWide: boolean): FigureNode | null {
    const text = this.#text;
    // The picture takes complete lines, so nothing else may be on them.
    const lineStart = text.lastIndexOf('\n', begin.from - 1) + 1;
    if (text.slice(lineStart, begin.from).trim()) return null;
    if (text.slice(end.to, this.#lineEnd(end.to)).trim()) return null;

    const placement = this.#group(begin.to, end.from, '[') ?? { from: begin.to, to: begin.to };
    let image: FigureNode['image'] | null = null;
    let caption: Range | null = null;
    let isCentered = false;
    let position = placement.to;
    while (position < end.from) {
      if (/\s/.test(text[position]!)) {
        position++;
        continue;
      }
      const command = /^\\(centering|includegraphics|caption\*?|label)(?![a-zA-Z@*])/.exec(
        text.slice(position, position + 30),
      );
      if (!command) return null;
      const from = position;
      const name = command[1]!;
      const nameEnd = from + command[0].length;
      if (name === 'centering') {
        isCentered = true;
        position = nameEnd;
        continue;
      }
      const optional = name === 'label' ? null : this.#group(nameEnd, end.from, '[');
      const group = this.#group(optional?.to ?? nameEnd, end.from, '{');
      if (!group) return null;
      const inner = { from: group.from + 1, to: group.to - 1 };
      position = group.to;
      if (name === 'includegraphics') {
        const optionList = optional && { from: optional.from + 1, to: optional.to - 1 };
        const options = optionList ? this.#imageOptions(optionList) : [];
        // A name with a command in it is only known to LaTeX.
        if (
          image ||
          !options ||
          !/^[^\\{}%#~\n]*[^\\{}%#~\s][^\\{}%#~\n]*$/.test(text.slice(inner.from, inner.to))
        )
          return null;
        image = { from, to: group.to, optionList, options, optionsAt: nameEnd, path: inner };
      } else if (name !== 'label') {
        const code = text.slice(inner.from, inner.to);
        if (caption || NOT_IN_CAPTION.test(code) || this.#hasComment(inner)) return null;
        // Line breaks at the edges only make the code readable.
        const start = /^\s*\n\s*/.exec(code)?.[0].length ?? 0;
        const rest = code.slice(start);
        const length = rest.length - (/\s*\n\s*$/.exec(rest)?.[0].length ?? 0);
        caption = { from: inner.from + start, to: inner.from + start + length };
      }
    }
    if (!image) return null;
    return {
      kind: 'figure',
      from: begin.from,
      to: end.to,
      isWide,
      isCentered,
      placement,
      image,
      caption,
    };
  }

  /** Reads options such as "width=5cm, scale=2". Returns null if one changes the picture. */
  #imageOptions(list: Range): ImageOption[] | null {
    const code = this.#text.slice(list.from, list.to);
    if (/[{}%]/.test(code)) return null;
    const options: ImageOption[] = [];
    let from = list.from;
    for (const part of code.split(',')) {
      const [, key = '', before = '', value = ''] = /^\s*([^=\s]*)(\s*=?\s*)(.*?)\s*$/s.exec(part)!;
      const start = from + part.length - part.trimStart().length;
      const valueFrom = start + key.length + before.length;
      const option = { from, to: from + part.length, key, value, valueFrom };
      from = option.to + 1;
      if (!part.trim()) continue; // LaTeX ignores an extra comma
      if (!SIZE_OPTIONS.has(option.key) || options.some((other) => other.key === option.key))
        return null;
      options.push(option);
    }
    const has = (key: string) => options.some((option) => option.key === key);
    // Both sizes together stretch the picture.
    return has('width') && has('height') && !has('keepaspectratio') ? null : options;
  }

  #hasComment({ from, to }: Range): boolean {
    for (let i = from; i < to; i++) {
      if (this.#text[i] === '\\') i++;
      else if (this.#text[i] === '%') return true;
    }
    return false;
  }

  #environmentLabel(name: string, plain: string, from: number, to: number): string {
    let label = ENVIRONMENT_LABELS.get(plain) ?? name;
    if (plain === 'figure' && this.#find('\\begin{axis}', from, to) !== -1) label = 'Plot';
    if (plain !== 'figure' && plain !== 'table') return label;
    const caption = this.#find('\\caption', from, to);
    if (caption === -1) return label;
    const text = this.#arguments(caption + '\\caption'.length, to).groups.at(-1);
    return text ? `${label}: ${shorten(text)}` : label;
  }

  /** Finds the \end that belongs to a \begin, skipping inner ones with the same name. */
  #environmentEnd(name: string, from: number, limit: number): Range | null {
    const end = `\\end{${name}}`;
    if (VERBATIM.has(name.replace('*', ''))) {
      const at = this.#text.indexOf(end, from);
      return at === -1 || at >= limit ? null : { from: at, to: at + end.length };
    }
    let open = 1;
    for (let i = from; i < limit; i++) {
      const char = this.#text[i];
      if (char === '%') i = this.#lineEnd(i);
      else if (char === '\\') {
        if (this.#text.startsWith(`\\begin{${name}}`, i)) open++;
        else if (this.#text.startsWith(end, i) && --open === 0) {
          return { from: i, to: i + end.length };
        }
        i++;
      }
    }
    return null;
  }

  /** Finds a text outside comments. */
  #find(wanted: string, from: number, limit: number): number {
    for (let i = from; i < limit; i++) {
      if (this.#text.startsWith(wanted, i)) return i;
      if (this.#text[i] === '%') i = this.#lineEnd(i);
      else if (this.#text[i] === '\\') i++;
    }
    return -1;
  }

  /** Reads the arguments that follow a command directly: [...] and {...}. */
  #arguments(from: number, limit: number): { to: number; groups: string[] } {
    const groups: string[] = [];
    let to = from;
    for (;;) {
      const optional = this.#group(to, limit, '[');
      const group = optional ?? this.#group(to, limit, '{');
      if (!group) return { to, groups };
      if (!optional) groups.push(this.#text.slice(group.from + 1, group.to - 1));
      to = group.to;
    }
  }

  /** Returns the group that starts exactly here, with its brackets. */
  #group(from: number, limit: number, open: '{' | '['): Range | null {
    if (this.#text[from] !== open) return null;
    const close = open === '{' ? '}' : ']';
    let braces = 0;
    for (let i = from + 1; i < limit; i++) {
      const char = this.#text[i]!;
      if (char === '\\') i++;
      else if (char === '%') i = this.#lineEnd(i);
      else if (braces === 0 && char === close) return { from, to: i + 1 };
      else if (char === '{') braces++;
      else if (char === '}') braces--;
      if (braces < 0) return null;
    }
    return null;
  }

  #lineEnd(position: number): number {
    const end = this.#text.indexOf('\n', position);
    return end === -1 ? this.#text.length : end;
  }
}

/** Shortens a text for a chip and puts it on one line. */
function shorten(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 60 ? `${line.slice(0, 57)}...` : line;
}
