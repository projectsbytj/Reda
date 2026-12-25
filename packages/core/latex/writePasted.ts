/**
 * Writes the blocks that readPasted.ts has found as LaTeX.
 *
 * Every letter of the copied text is escaped, so nothing in it can become a command. Only
 * the source of a formula is taken over, after pastedMath.ts has checked it.
 */

import { readFormula } from './pastedMath.ts';
import {
  inlineOf,
  isEmpty,
  type Inline,
  type InlineStyle,
  type PastedBlock,
  type PastedList,
  type PastedTable,
} from './readPasted.ts';
import { cellToLatex, isNumber } from './table.ts';
import { escapeText } from './visualEdits.ts';

/** What the document allows. */
export interface WriteOptions {
  /**
   * The level of the headings: 0 if the highest one is \chapter, 1 if it is \section, and null if the
   * class has none.
   */
  topLevel: 0 | 1 | null;
  /** The level of the heading above the place, or null if it is not known. */
  levelAbove: number | null;
  /** How many lists are around the place, and how many of them have numbers. */
  listDepth: number;
  numberedDepth: number;
  /** Formatting that the place has already. */
  styles: ReadonlySet<keyof InlineStyle>;
  /** Asks for a package. False if the document does not have it and cannot get it. */
  usePackage: (name: string) => boolean;
  /** Returns a label for a table that is not used yet. */
  tableLabel: () => string;
}

/**
 * Where a part of a sentence goes. Only "body" can have line breaks and equations on lines of
 * their own. In a "line", such as a caption or a cell, and in a "note", a footnote would get
 * lost or stop LaTeX, so its text goes in brackets.
 */
export type InlinePlace = 'body' | 'line' | 'note' | 'heading';

const HEADINGS = ['chapter', 'section', 'subsection', 'subsubsection', 'paragraph'];
/** LaTeX stops with an error if more lists of one kind are inside each other. */
const MAX_DEPTH = 4;
/** A longer underlined text would run off the page, because LaTeX cannot break it. */
const MAX_UNDERLINED = 60;
/** About as many letters fit in a line. */
const LINE_LENGTH = 80;
/** A table with more rows gets its own pages. */
const MAX_ROWS = 30;
const COUNTERS = ['enumi', 'enumii', 'enumiii', 'enumiv'];

/** The formatting from the outside to the inside, with its command. */
const COMMANDS: [keyof InlineStyle, string][] = [
  ['href', ''],
  ['bold', 'textbf'],
  ['italic', 'textit'],
  ['smallcaps', 'textsc'],
  ['underline', 'underline'],
  ['mono', 'texttt'],
  ['script', ''],
];

/** Writes blocks as LaTeX. */
export class PasteWriter {
  readonly #options: WriteOptions;
  /** The headings above the next one: the level in the page and in the document. */
  #outline: { from: number; to: number }[] = [];
  /** How many equations have a mark in place of them. */
  equations = 0;

  constructor(options: WriteOptions) {
    this.#options = options;
  }

  /** Writes complete paragraphs, lists and so on, with empty lines between them. */
  blocks(blocks: readonly PastedBlock[]): string {
    const { listDepth, numberedDepth } = this.#options;
    return this.#blocks(blocks, listDepth, numberedDepth);
  }

  /** Writes everything as one line of text, for places that can hold only that. */
  line(blocks: readonly PastedBlock[], place: InlinePlace): string {
    return this.#inline(inlineOf(blocks), place);
  }

  /** Writes the items of a list without \item, to add them to a list that is there. */
  items(list: PastedList): string[] {
    const { listDepth, numberedDepth } = this.#options;
    return this.#items(list, listDepth, numberedDepth);
  }

  #blocks(blocks: readonly PastedBlock[], depth: number, numbered: number): string {
    let result = '';
    /** The numbers that would come next in the lists so far. */
    const next = new Set<number>();
    for (const block of blocks) {
      let code: string;
      if (block.kind === 'paragraph') code = this.#inline(block.content, 'body');
      else if (block.kind === 'heading') code = this.#heading(block, depth > 0);
      else if (block.kind === 'code') code = this.#listing(block.text);
      else if (block.kind === 'table') code = this.#table(block, depth > 0);
      else if (block.kind === 'quote') {
        code = `\\begin{quote}\n${this.#blocks(block.blocks, depth, numbered)}\n\\end{quote}`;
      } else {
        // The numbers go on after a paragraph between two items, as in the original.
        const goesOn = block.isOrdered && block.start > 1 && next.has(block.start);
        code = this.#list(block, depth, numbered, goesOn);
        if (block.isOrdered) next.add(block.start + block.items.length);
      }
      if (!code) continue;
      // A list inside an item belongs to the text before it.
      const isClose = depth > 0 && block.kind === 'list';
      if (result) result += isClose ? '\n' : '\n\n';
      result += code;
    }
    return result;
  }

  #heading({ level, content }: { level: number; content: Inline[] }, isInList: boolean): string {
    const { topLevel, levelAbove } = this.#options;
    if (topLevel === null || isInList) {
      return this.#inline(
        content.map((inline) =>
          inline.kind === 'break' || inline.kind === 'note'
            ? inline
            : { ...inline, style: { ...inline.style, bold: true } },
        ),
        'line',
      );
    }
    while (this.#outline.length > 0 && this.#outline.at(-1)!.from >= level) this.#outline.pop();
    const above = this.#outline.at(-1)?.to ?? levelAbove;
    // No level is left out: the numbers would be "2.0.1".
    const to = Math.min(topLevel + level - 1, above === null ? Infinity : above + 1);
    this.#outline.push({ from: level, to });
    const command = HEADINGS[Math.min(Math.max(to, topLevel), HEADINGS.length - 1)]!;
    const code = this.#inline(content, 'heading');
    const hasNote = content.some(({ kind }) => kind === 'note');
    if (!hasNote) return `\\${command}{${code}}`;
    // Without the second title, the note would also be in the table of contents.
    const short = this.#inline(
      content.filter(({ kind }) => kind !== 'note'),
      'line',
    );
    return `\\${command}[{${short}}]{${code}}`;
  }

  #listing(text: string): string {
    if (!text.includes('\\end{verbatim}')) {
      return `\\begin{verbatim}\n${text.replaceAll('\t', '    ')}\n\\end{verbatim}`;
    }
    return text
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => this.#inline([{ kind: 'text', text: line, style: { mono: true } }], 'line'))
      .join('\\\\\n');
  }

  #list(list: PastedList, depth: number, numbered: number, goesOn: boolean): string {
    const name = list.isOrdered ? 'enumerate' : 'itemize';
    const inner = numbered + (list.isOrdered ? 1 : 0);
    const items = this.#items(list, depth + 1, inner).map((item) => `  \\item ${item}`.trimEnd());
    const start = goesOn ? [`  \\setcounter{${COUNTERS[inner - 1]}}{${list.start - 1}}`] : [];
    return [`\\begin{${name}}`, ...start, ...items, `\\end{${name}}`].join('\n');
  }

  /** @param depth How many lists are around the contents of the items. */
  #items(list: PastedList, depth: number, numbered: number): string[] {
    const items = depth < MAX_DEPTH ? list.items : list.items.flatMap(withoutLists);
    return items.map((blocks) =>
      indent(this.#blocks(blocks, depth, numbered)).replace(/^[[*]/, '{$&}'),
    );
  }

  #table({ rows, caption }: PastedTable, isInList: boolean): string {
    const { usePackage, tableLabel } = this.#options;
    const texts = rows.map((row) => row.map((cell) => plainText(cell)));
    const [first = [], ...others] = texts;
    const isNumeric = (values: readonly string[]) =>
      values.some(Boolean) && values.every((value) => !value || isNumber(value));
    const hasHeading = others.length > 0 && !isNumeric(first);
    const body = hasHeading ? others : texts;

    const lengths = first.map((_, column) =>
      Math.max(...texts.map((row) => row[column]!.length), 1),
    );
    const isWide = lengths.reduce((sum, length) => sum + length, 0) > LINE_LENGTH;
    const isBroken = (length: number) => isWide && length > 15;
    const fixed = lengths.filter((length) => !isBroken(length));
    const left =
      0.96 - 0.03 * lengths.length - fixed.reduce((sum, length) => sum + length, 0) / LINE_LENGTH;
    const weight = (length: number) => Math.min(length, LINE_LENGTH);
    const total = lengths.filter(isBroken).reduce((sum, length) => sum + weight(length), 0);
    const columns = lengths.map((length, column) => {
      if (isBroken(length)) {
        const width = Math.max(0.08, (left * weight(length)) / total);
        return `p{${width.toFixed(2)}\\linewidth}`;
      }
      return isNumeric(body.map((row) => row[column]!)) ? 'r' : 'l';
    });

    const lines = rows.map((row, index) => {
      const cells = row.map((cell, column) => {
        const text = texts[index]![column]!;
        const isPlain = cell.every(
          (inline) => inline.kind === 'text' && !Object.values(inline.style).some(Boolean),
        );
        return isPlain && isNumber(text) ? cellToLatex(text) : this.#inline(cell, 'line');
      });
      // LaTeX would read [ or * at the start of a row as an option of the row before it.
      const line = cells.join(' & ').replace(/^[[*]/, '{$&}').trimStart();
      return `    ${line} \\\\`;
    });
    const isLong = !isInList && rows.length > MAX_ROWS && usePackage('longtable');
    const [top, middle, bottom] = usePackage('booktabs')
      ? ['    \\toprule', '    \\midrule', '    \\bottomrule']
      : ['    \\hline', '    \\hline', '    \\hline'];
    const spec = columns.join('');
    const grid = [
      top!,
      ...(hasHeading ? [lines[0]!, middle!] : []),
      // The caption and its label are only on the first page.
      ...(hasHeading && isLong
        ? ['    \\endfirsthead', top!, lines[0]!, middle!, '    \\endhead']
        : []),
      ...(hasHeading ? lines.slice(1) : lines),
      bottom!,
    ];
    const title = caption && this.#inline(caption, 'line');
    if (isLong) {
      return [
        `\\begin{longtable}{${spec}}`,
        ...(title ? [`  \\caption{${title}}`, `  \\label{${tableLabel()}} \\\\`] : []),
        ...grid,
        '\\end{longtable}',
      ].join('\n');
    }
    const table = [`  \\begin{tabular}{${spec}}`, ...grid, '  \\end{tabular}'];
    if (!title) return ['\\begin{center}', ...table, '\\end{center}'].join('\n');
    return [
      '\\begin{table}[htbp]',
      '  \\centering',
      `  \\caption{${title}}`,
      `  \\label{${tableLabel()}}`,
      '  \\medskip',
      ...table,
      '\\end{table}',
    ].join('\n');
  }

  #inline(content: readonly Inline[], place: InlinePlace): string {
    const { styles } = this.#options;
    const left = content.map((inline): Inline => {
      if (inline.kind === 'note' || inline.kind === 'break') return inline;
      const style = { ...inline.style };
      for (const name of styles) delete style[name];
      return { ...inline, style };
    });
    const tidied = tidyInline(left, place === 'body');
    const code = this.#group(tidied, 0, place)
      .replace(/ +(\n\\\[\n)/g, '$1')
      .replace(/(\n\\\]\n) +/g, '$1')
      .trim();
    // LaTeX would read [ or * after a line break as an option of it.
    return code.replace(/(\\\\\n)([[*])/g, '$1{$2}');
  }

  /** Writes parts with the same formatting together, from the outside to the inside. */
  #group(content: readonly Inline[], index: number, place: InlinePlace): string {
    const entry = COMMANDS[index];
    if (!entry) return content.map((inline) => this.#leaf(inline, place)).join('');
    const [name, command] = entry;
    const valueOf = (inline: Inline) => ('style' in inline && inline.style[name]) || undefined;
    let result = '';
    for (let from = 0; from < content.length;) {
      const value = valueOf(content[from]!);
      let to = from + 1;
      while (to < content.length && valueOf(content[to]!) === value) to++;
      const part = content.slice(from, to);
      from = to;
      const code = this.#group(part, index + 1, place);
      const inner = code.trim();
      if (!value || !inner) {
        result += code;
        continue;
      }
      // Spaces at the edges stay outside, as people would write it.
      const start = code.slice(0, code.length - code.trimStart().length);
      const end = code.slice(code.trimEnd().length);
      const text = plainText(part);
      const styled =
        name === 'href'
          ? this.#link(value as string, inner, text, place)
          : styledCode(name, command, value, inner, text);
      result += start + styled + end;
    }
    return result;
  }

  #link(address: string, code: string, text: string, place: InlinePlace): string {
    if (!this.#options.usePackage('hyperref')) {
      const isShown = text === address || `mailto:${text}` === address;
      return isShown ? code : `${code} (${escapeText(address.replace(/^mailto:/i, ''))})`;
    }
    const escaped = address.replace(/[%#&]/g, '\\$&');
    // \url can be broken at the end of a line. In a heading, a "#" in it stops LaTeX.
    return text === address && place !== 'heading'
      ? `\\url{${escaped}}`
      : `\\href{${escaped}}{${code}}`;
  }

  #leaf(inline: Inline, place: InlinePlace): string {
    switch (inline.kind) {
      case 'text':
        return textCode(inline.text, inline.style.mono === true);
      case 'break':
        return place === 'body' ? '\\\\\n' : ' ';
      case 'note': {
        const code = this.#inline(inline.content, 'note');
        if (!code) return '';
        return place === 'body' || place === 'heading' ? `\\footnote{${code}}` : ` (${code})`;
      }
      case 'equation':
        return this.#mark(inline.hint);
      case 'formula': {
        const formula = readFormula(inline.source);
        if (!formula?.packages.every((name) => this.#options.usePackage(name))) {
          return this.#mark(inline.source.replace(/\s+/g, ' ').trim());
        }
        return inline.display && place === 'body'
          ? `\n\\[\n  ${formula.code}\n\\]\n`
          : `\\(${formula.code}\\)`;
      }
    }
  }

  /** Marks the place of an equation. "Check document" finds every TODO in the text. */
  #mark(hint: string): string {
    this.equations++;
    const short = [...hint].length > 60 ? `${[...hint].slice(0, 57).join('')}...` : hint;
    return `(TODO: equation${short ? ` ${escapeText(short)}` : ''})`;
  }
}

/** Writes one kind of formatting around code that is written already. */
function styledCode(
  name: keyof InlineStyle,
  command: string,
  value: string | true,
  code: string,
  text: string,
): string {
  if (name === 'script') {
    const number = text.replaceAll('−', '-');
    // As a formula, the visual view shows it like the PDF.
    if (/^[-+=()\d]+$/.test(number)) return `$${value}{${number}}$`;
    return `\\${value === '^' ? 'textsuperscript' : 'textsubscript'}{${code}}`;
  }
  if (name === 'underline' && text.length > MAX_UNDERLINED) return code;
  return `\\${command}{${code}}`;
}

/** Escapes a text. Typewriter text shows exactly what the source has. */
function textCode(text: string, isMono: boolean): string {
  const escaped = isMono
    ? text
        .split(/([“”])/)
        .map((part) => (/[“”]/.test(part) ? part : escapeText(part)))
        .join('')
    : escapeText(text);
  return (
    escaped
      // LaTeX would make a dash of two hyphens.
      .replace(/-(?=-)/g, '-\\/')
      .replaceAll('\u00ad', '\\-')
      .replaceAll('\u00a0', '~')
  );
}

/** Moves all lines but the first to the right, except in listings, which show every space. */
function indent(code: string): string {
  let isListing = false;
  return code
    .split('\n')
    .map((line, index) => {
      const isInside = isListing;
      if (line.trim() === '\\begin{verbatim}') isListing = true;
      if (line.trim() === '\\end{verbatim}') isListing = false;
      return index === 0 || !line || isInside ? line : `    ${line}`;
    })
    .join('\n');
}

/** Turns an item with lists in it into several items. */
function withoutLists(blocks: readonly PastedBlock[]): PastedBlock[][] {
  const items: PastedBlock[][] = [];
  let isNew = true;
  for (const block of blocks) {
    if (block.kind === 'list') {
      items.push(...block.items.flatMap(withoutLists));
      isNew = true;
    } else if (isNew) {
      items.push([block]);
      isNew = false;
    } else items.at(-1)!.push(block);
  }
  return items.length > 0 ? items : [[]];
}

/** The text without formatting, on one line. */
export function plainText(content: readonly Inline[]): string {
  return content
    .map((inline) => (inline.kind === 'text' ? inline.text : inline.kind === 'break' ? ' ' : '?'))
    .join('')
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();
}

const INVISIBLE = /[\u200b\u2060\ufeff\u200e\u200f\u202a-\u202e]/g;
const SPACES = /[ \t\r\n\f\v\u00a0]+/g;

/**
 * Joins the spaces of a paragraph, gives straight quotes a direction, and joins parts with the
 * same formatting. Programs split a sentence into many parts without any reason.
 */
function tidyInline(content: readonly Inline[], hasBreaks: boolean): Inline[] {
  const result: Inline[] = [];
  /** The last letter, or a space at the start of a line. */
  let before = ' ';
  let isQuoted = false;
  const last = () => result.at(-1);
  const trimEnd = () => {
    for (let end = last(); end?.kind === 'text'; end = last()) {
      end.text = end.text.replace(/[ \u00a0]+$/, '');
      if (end.text) return;
      result.pop();
    }
  };
  for (const inline of content) {
    if (inline.kind === 'break' && hasBreaks) {
      trimEnd();
      result.push(inline);
      before = ' ';
      continue;
    }
    if (inline.kind !== 'text' && inline.kind !== 'break') {
      // An equation on lines of its own cannot be inside bold text.
      const isApart = inline.kind === 'formula' && inline.display && hasBreaks;
      result.push(isApart ? { ...inline, style: {} } : { ...inline });
      before = 'x';
      continue;
    }
    const style = inline.kind === 'text' ? inline.style : {};
    let text = (inline.kind === 'text' ? inline.text : ' ')
      .replace(INVISIBLE, '')
      // Programs write several fixed spaces for a gap. One of them keeps two words together.
      .replace(SPACES, (gap) => (gap === '\u00a0' ? gap : ' '));
    const isGap = (char: string) => char === ' ' || char === '\u00a0';
    if (isGap(before)) {
      const isDouble = isGap(text[0] ?? '');
      text = text.replace(/^[ \u00a0]+/, '');
      const end = last();
      if (isDouble && before === '\u00a0' && end?.kind === 'text') {
        end.text = `${end.text.slice(0, -1)} `;
        before = ' ';
      }
    }
    if (!text) continue;
    if (!style.mono) {
      text = text.replace(/"/g, (_, index: number) => {
        const previous = index > 0 ? text[index - 1]! : before;
        const isStart = /[\s\u00a0([{–—/-]/.test(previous);
        // After a number they mean inches, but not at the end of a quotation.
        if (!isStart && !isQuoted && /\d/.test(previous)) return '”';
        isQuoted = isStart;
        return isStart ? '“' : '”';
      });
    }
    before = text.at(-1)!;
    result.push({ kind: 'text', text, style: { ...style } });
  }
  trimEnd();

  // A space between two bold words is bold too, and the one after them is not.
  result.forEach((inline, index) => {
    if (inline.kind !== 'text' || inline.text.trim()) return;
    const [left, right] = [result[index - 1], result[index + 1]];
    if (!left || !right || !('style' in left) || !('style' in right)) {
      inline.style = {};
      return;
    }
    const a = left.style;
    const b = right.style;
    inline.style = Object.fromEntries(
      Object.entries(a).filter(([name, value]) => b[name as keyof InlineStyle] === value),
    );
  });
  const joined: Inline[] = [];
  const keyOf = (style: InlineStyle) =>
    COMMANDS.map(([name]) => (style[name] ? String(style[name]) : '')).join('|');
  for (const inline of result) {
    const end = joined.at(-1);
    if (
      inline.kind === 'text' &&
      end?.kind === 'text' &&
      keyOf(inline.style) === keyOf(end.style)
    ) {
      end.text += inline.text;
    } else joined.push(inline);
  }
  return isEmpty(joined) ? [] : joined;
}
