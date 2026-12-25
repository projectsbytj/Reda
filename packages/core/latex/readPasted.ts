/**
 * Reads formatted text that was copied in Word, Google Docs, LibreOffice or on a website.
 *
 * The programs write very different HTML for the same text: Word has no lists, only paragraphs
 * with a bullet in front, and Google Docs puts everything into an element for bold text that is
 * not bold. The result here is the same simple list of blocks for all of them, without fonts,
 * colours and sizes. writePasted.ts turns it into LaTeX.
 */

import {
  classOf,
  findElement,
  isElement,
  styleOf,
  textOf,
  type PastedElement,
  type PastedNode,
} from './pastedTree.ts';

/** The formatting of a part of a sentence. */
export interface InlineStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  mono?: boolean;
  smallcaps?: boolean;
  script?: '^' | '_';
  /** Address of a link. Only addresses of websites and for mail get here. */
  href?: string;
}

/** A part of a paragraph. */
export type Inline =
  | { kind: 'text'; text: string; style: InlineStyle }
  | { kind: 'break' }
  /** A formula with its LaTeX source. */
  | { kind: 'formula'; source: string; display: boolean; style: InlineStyle }
  /** A formula without a source. The hint is what can be read of it, or empty. */
  | { kind: 'equation'; hint: string; style: InlineStyle }
  | { kind: 'note'; content: Inline[] };

export interface PastedList {
  kind: 'list';
  isOrdered: boolean;
  /** The number of the first item. */
  start: number;
  items: PastedBlock[][];
}

export interface PastedTable {
  kind: 'table';
  /** All rows have the same number of cells. */
  rows: Inline[][][];
  caption: Inline[] | null;
}

export type PastedBlock =
  | { kind: 'paragraph'; content: Inline[]; isCaption?: boolean }
  /** Level 1 is the highest. */
  | { kind: 'heading'; level: number; content: Inline[] }
  | { kind: 'quote'; blocks: PastedBlock[] }
  | { kind: 'code'; text: string }
  | PastedList
  | PastedTable;

/** Things that are not pasted, with the word for one of them. */
export type LeftOut =
  'picture' | 'video' | 'comment' | 'footnote' | 'deleted passage' | 'table of contents';

/** Everything that is known about the copied text. */
export interface Pasted {
  blocks: PastedBlock[];
  leftOut: Map<LeftOut, number>;
  /** True if text was crossed out. It is pasted without the line. */
  hasStrike: boolean;
  /** False if the plain text from the clipboard says the same. */
  hasFormatting: boolean;
  /** The kind of program that the text comes from, as far as it matters. */
  source: 'spreadsheet' | 'writer' | 'page';
}

/** An item before the lists are put together. */
interface ListEntry {
  kind: 'entry';
  level: number;
  isOrdered: boolean;
  start: number;
  /** Items with another key belong to another list. */
  key: string;
  blocks: PastedBlock[];
}

type Entry = PastedBlock | ListEntry;

/** Elements that start on a new line. */
const BLOCK =
  /^(?:p|div|h[1-6]|section|article|header|footer|main|aside|nav|figure|figcaption|address|dl|dt|dd|form|fieldset|details|summary|center|hr|body|html|tbody|thead|tfoot|tr|td|th|caption|table|ul|ol|li|menu|blockquote|pre)$/;
/** Elements without text for the reader. "o:p" is where Word marks the end of a paragraph. */
const HIDDEN =
  /^(?:head|title|style|script|meta|link|template|noscript|button|select|textarea|input|xml|colgroup|col|map|audio|annotation|annotation-xml|rp|rt)$/;
const CONDITION = /^\[if\s+([^\]]*)\]/;
/** Parts that Word adds for programs without lists, footnotes and so on. */
const FALLBACK =
  /^!(?:supportLists|supportFootnotes|supportEndnotes|supportAnnotations|supportEmptyParas|supportLineBreakNewLine|msEquation)$/;
const MONOSPACE = /mono|courier|consolas|menlo|monaco|lucida console/;
/** Rows and columns beyond this are a mistake in the page. */
const MAX_SPAN = 50;

/** Reads the copied page. */
export function readPasted(root: PastedNode): Pasted {
  return new Reader(root).read();
}

class Reader {
  readonly #root: PastedNode;
  readonly #leftOut = new Map<LeftOut, number>();
  /** The texts of footnotes and endnotes, by the name that a link to them has. */
  readonly #notes = new Map<string, PastedElement>();
  readonly #noteElements = new Set<PastedElement>();
  readonly #openNotes = new Set<PastedElement>();
  readonly #source: Pasted['source'];
  #hasStrike = false;
  #hasFormatting = false;
  /** False as soon as there is a letter that is not code. */
  #isOnlyCode = true;

  constructor(root: PastedNode) {
    this.#root = root;
    this.#source = sourceOf(root);
    this.#findNotes(root);
  }

  read(): Pasted {
    const sink = new Sink();
    this.#walk(this.#root, {}, sink);
    const blocks = sink.finish();
    // Word and Google Docs separate paragraphs in their plain text by a single line break,
    // which means nothing in LaTeX.
    const hasParagraphs = this.#source === 'writer' && blocks.length > 1;
    const hasFormatting =
      this.#source !== 'spreadsheet' &&
      !this.#isOnlyCode &&
      blocks.length > 0 &&
      (this.#hasFormatting || hasParagraphs || this.#leftOut.size > 0);
    return {
      blocks,
      leftOut: this.#leftOut,
      hasStrike: this.#hasStrike,
      hasFormatting,
      source: this.#source,
    };
  }

  /** Finds the texts of footnotes, which are at the end of the copied text. */
  #findNotes(node: PastedNode): void {
    if (!isElement(node)) return;
    const { id = '' } = node.attributes;
    const isWordNote = /^(?:foot|end)note$/.test(styleOf(node).get('mso-element') ?? '');
    if ((isWordNote && id) || /^sd(?:foot|end)note\d+$/.test(id)) {
      this.#notes.set(id, node);
      this.#noteElements.add(node);
      return;
    }
    // Google Docs as a web page: a paragraph that starts with a link back to the text.
    if (node.tag === 'p' || node.tag === 'div') {
      const first = node.children.find((child) => isElement(child) || textOf(child).trim());
      const link = first && findElement(first, ({ tag }) => tag === 'a');
      const name = (link && link.attributes.id) || '';
      if (/^ftnt\d+$/.test(name)) {
        this.#notes.set(name, node);
        this.#noteElements.add(node);
        return;
      }
      if (/^cmnt\d+$/.test(name)) {
        this.#noteElements.add(node);
        return;
      }
    }
    for (const child of node.children) this.#findNotes(child);
  }

  #omit(what: LeftOut): void {
    this.#leftOut.set(what, (this.#leftOut.get(what) ?? 0) + 1);
  }

  /** Reads the children of an element. Word's conditions are comments between them. */
  #walkChildren(parent: PastedElement, style: InlineStyle, sink: Sink): void {
    const { children } = parent;
    /** True directly after an equation, so that its picture is not another one. */
    let isMarked = false;
    for (let index = 0; index < children.length; index++) {
      const child = children[index]!;
      if (typeof child === 'string' || isElement(child)) {
        if (typeof child !== 'string' || child.trim()) isMarked = false;
        this.#walk(child, style, sink);
        continue;
      }
      const condition = CONDITION.exec(child.comment)?.[1]?.trim() ?? '';
      if (/^gte msEquation/.test(condition) && /<m:oMath/i.test(child.comment)) {
        this.#equation(textOfCode(child.comment), style, sink);
        isMarked = true;
        continue;
      }
      const end = children.findIndex(
        (other, at) =>
          at > index &&
          typeof other !== 'string' &&
          !isElement(other) &&
          /^\[endif\]/.test(other.comment),
      );
      if (end === -1) continue;
      const inside = children.slice(index + 1, end);
      if (condition === '!vml' && isOldEquation(children.slice(end + 1, end + 4))) {
        this.#equation('', style, sink);
        index = end;
      } else if (FALLBACK.test(condition)) {
        if (condition === '!msEquation' && !isMarked) this.#equation('', style, sink);
        for (const node of inside) {
          if (findElement(node, (element) => /\bmsocomanchor\b/.test(classOf(element))))
            this.#omit('comment');
        }
        isMarked = false;
        index = end;
      }
    }
  }

  #equation(hint: string, style: InlineStyle, sink: Sink): void {
    this.#hasFormatting = true;
    this.#isOnlyCode = false;
    sink.add({ kind: 'equation', hint: tidyHint(hint), style });
  }

  #formula(source: string, display: boolean, style: InlineStyle, sink: Sink): void {
    this.#hasFormatting = true;
    this.#isOnlyCode = false;
    sink.add({ kind: 'formula', source, display, style });
  }

  #text(text: string, style: InlineStyle, sink: Sink): void {
    if (text.trim()) {
      if (!style.mono) this.#isOnlyCode = false;
      if (Object.values(style).some(Boolean)) this.#hasFormatting = true;
    }
    sink.add({ kind: 'text', text, style });
  }

  #walk(node: PastedNode, outer: InlineStyle, sink: Sink): void {
    if (typeof node === 'string') return this.#text(node, outer, sink);
    if (!isElement(node)) return;
    const { tag, attributes } = node;
    const css = styleOf(node);
    const names = classOf(node);
    if (HIDDEN.test(tag)) {
      if (tag === 'script' && /^math\/tex/.test(attributes.type ?? '')) {
        // MathJax draws the formula in the elements before its source.
        sink.dropEquation();
        this.#formula(textOf(node), /mode=display/.test(attributes.type!), outer, sink);
      }
      return;
    }
    if (css.get('mso-hide') === 'all' || css.get('mso-element') === 'comment-list') return;
    if (css.get('mso-list') === 'ignore' || this.#noteElements.has(node)) return;
    if (css.get('mso-special-character') === 'comment') return;
    if (/^(?:foot|end)note-list$/.test(css.get('mso-element') ?? '')) return;
    if (this.#math(node, outer, sink)) return;
    // The source of a formula can be in a part that the page itself does not show.
    if (css.get('display') === 'none') return;
    if (/\bMathJax_Preview\b|\bApple-interchange-newline\b/.test(names)) return;
    if (tag === 'del' && attributes.datetime) return this.#omit('deleted passage');

    // Safari and Chrome write a normal space between two elements in this way.
    if (/\bApple-converted-space\b/.test(names)) return this.#text(' ', outer, sink);
    if (tag === 'br') return sink.add({ kind: 'break' });
    if (tag === 'img' || tag === 'svg' || tag === 'canvas' || tag === 'object') {
      return this.#picture(node, sink);
    }
    if (tag === 'video' || tag === 'iframe') return this.#omit('video');

    const style = this.#styleAt(node, outer);
    if (tag === 'a' && this.#link(node, style, sink)) return;
    if (tag === 'table') return this.#table(node, style, sink);
    if (/^(?:ul|ol|menu)$/.test(tag)) return this.#list(node, style, sink, 1);
    if (tag === 'li') return this.#item(node, style, sink, 1, false, 1);
    if (!BLOCK.test(tag)) return this.#walkChildren(node, style, sink);
    this.#block(node, style, sink);
  }

  /** Reads an element that starts on a new line. */
  #block(node: PastedElement, style: InlineStyle, sink: Sink): void {
    const { tag, attributes } = node;
    const css = styleOf(node);
    const names = classOf(node);
    if (/\bMsoToc(?:\d|Heading)/.test(names)) {
      // LaTeX writes its own, with \tableofcontents.
      if (!this.#leftOut.has('table of contents')) this.#omit('table of contents');
      return;
    }
    if (tag === 'pre') {
      const text = codeOf(node);
      if (text.trim()) {
        this.#hasFormatting = true;
        sink.push({ kind: 'code', text: text.replace(/^\n+|\s+$/g, '') });
      }
      return;
    }
    const outline = Number(css.get('mso-outline-level') ?? NaN);
    const role = attributes.role === 'heading' ? Number(attributes['aria-level'] ?? 2) : NaN;
    const level =
      Number(/^h([1-6])$/.exec(tag)?.[1] ?? /\bMsoHeading([1-9])/.exec(names)?.[1] ?? NaN) ||
      outline ||
      role;
    if (level) {
      const content = inlineOf(this.#blocksOf(node, { ...style, bold: false, italic: false }));
      if (!isEmpty(content)) {
        this.#hasFormatting = true;
        sink.push({ kind: 'heading', level, content });
      }
      return;
    }
    if (tag === 'blockquote' || /\bMso(?:Intense)?Quote/.test(names)) {
      // Word sets quotes in italics, which is the choice of its style and not of the author.
      const isWord = tag !== 'blockquote';
      const blocks = this.#blocksOf(node, isWord ? { ...style, italic: false } : style);
      const before = sink.last;
      // Word has one element for each paragraph of a quote.
      if (isWord && before?.kind === 'quote') before.blocks.push(...blocks);
      else if (blocks.length > 0) sink.push({ kind: 'quote', blocks });
      if (blocks.length > 0) this.#hasFormatting = true;
      return;
    }
    const list = /^l(\d+)\s+level(\d+)(?:\s+lfo(\d+))?/.exec(css.get('mso-list') ?? '');
    if (list && !/^(?:td|th|tr|tbody|table)$/.test(tag)) {
      const marker = markerOf(node);
      const number = /^\(?(\d+)[.):]?\)?$/.exec(marker)?.[1];
      sink.push({
        kind: 'entry',
        level: Number(list[2]),
        isOrdered: /^\(?(?:[\p{L}\d]{1,7}[.):]\)?|\d[\d.]*|[\p{L}\d]{1,7}\))$/u.test(marker),
        start: Number(number ?? 1),
        key: `${list[1]} ${list[3] ?? ''}`,
        blocks: this.#blocksOf(node, style),
      });
      this.#hasFormatting = true;
      return;
    }
    const before = sink.last;
    if (/\bMsoList(?:Paragraph|Continue)/.test(names) && before?.kind === 'entry') {
      // Another paragraph of the same item: Word only moves it to the right.
      before.blocks.push(...this.#blocksOf(node, style));
      return;
    }
    if (/\bMsoTitle\b/.test(names) || tag === 'dt') style = { ...style, bold: true };
    if (/\bMsoCaption\b/.test(names)) {
      // The bold text and the colour come from the style of all captions.
      const content = inlineOf(this.#blocksOf(node, {}));
      if (!isEmpty(content)) sink.push({ kind: 'paragraph', content, isCaption: true });
      return;
    }
    sink.endParagraph();
    this.#walkChildren(node, style, sink);
    sink.endParagraph();
  }

  #blocksOf(node: PastedElement, style: InlineStyle): PastedBlock[] {
    const sink = new Sink();
    this.#walkChildren(node, style, sink);
    return sink.finish();
  }

  /** Reads the formatting of an element. Fonts, colours and sizes are ignored. */
  #styleAt(node: PastedElement, outer: InlineStyle): InlineStyle {
    const { tag } = node;
    const css = styleOf(node);
    const style = { ...outer };
    if (tag === 'b' || tag === 'strong') style.bold = true;
    if (/^(?:i|em|cite|dfn|var)$/.test(tag)) style.italic = true;
    if (tag === 'u' || (tag === 'ins' && this.#source !== 'writer')) style.underline = true;
    if (/^(?:code|kbd|samp|tt|pre)$/.test(tag)) style.mono = true;
    if (tag === 'sup') style.script = '^';
    if (tag === 'sub') style.script = '_';

    const weight = css.get('font-weight');
    if (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600) style.bold = true;
    // Google Docs puts everything into <b style="font-weight:normal">.
    else if (weight === 'normal' || Number(weight) <= 500) style.bold = false;
    const slant = css.get('font-style');
    if (slant) style.italic = /^(?:italic|oblique)/.test(slant);
    const line = `${css.get('text-decoration') ?? ''} ${css.get('text-decoration-line') ?? ''}`;
    if (/\bunderline\b/.test(line)) style.underline = true;
    else if (/\bnone\b/.test(line)) style.underline = false;
    if (/^(?:s|strike|del)$/.test(tag) || /\bline-through\b/.test(line)) {
      if (textOf(node).trim()) this.#hasStrike = this.#hasFormatting = true;
    }
    if (/small-caps/.test(css.get('font-variant') ?? css.get('font-variant-caps') ?? '')) {
      style.smallcaps = true;
    }
    const place = css.get('vertical-align');
    if (place === 'super') style.script = '^';
    else if (place === 'sub') style.script = '_';
    else if (place === 'baseline') delete style.script;
    // A font alone says nothing, but code editors also keep the spaces.
    const isPre = /^pre/.test(css.get('white-space') ?? '');
    if (isPre && this.#source === 'page' && MONOSPACE.test(css.get('font-family') ?? '')) {
      style.mono = true;
    }
    // The line under a link belongs to the link.
    if (style.href) style.underline = false;
    return style;
  }

  /** Reads links to notes and comments. Returns false for everything else. */
  #link(node: PastedElement, style: InlineStyle, sink: Sink): boolean {
    // Word can write the place of the copied file in front of the name.
    const href = (node.attributes.href ?? '').replace(/^file:[^#]*(?=#)/i, '');
    if (/\bmsocomanchor\b/.test(classOf(node)) || /^#(?:_msocom_|cmnt)\d/.test(href)) {
      this.#omit('comment');
      return true;
    }
    const name =
      /^#(?:_((?:ftn|edn)\d+)|(sd(?:foot|end)note\d+)sym|(ftnt\d+))$/.exec(href) ??
      /^#(?:_(?:ftn|edn)ref|sd(?:foot|end)note\d+anc|ftnt_ref)/.exec(href);
    if (name) {
      const id = name[1] ?? name[2] ?? name[3];
      // The number in front of the text of a note.
      if (id === undefined) return true;
      const note = this.#notes.get(id);
      if (!note || this.#openNotes.has(note)) {
        this.#omit('footnote');
        return true;
      }
      this.#openNotes.add(note);
      const content = inlineOf(this.#blocksOf(note, {}));
      this.#openNotes.delete(note);
      this.#hasFormatting = true;
      this.#isOnlyCode = false;
      if (!isEmpty(content)) sink.add({ kind: 'note', content });
      return true;
    }
    const address = linkAddress(href);
    if (address === null) return false;
    this.#walkChildren(node, { ...style, underline: false, href: address }, sink);
    return true;
  }

  /** Reads formulas. Returns false for everything else. */
  #math(node: PastedElement, style: InlineStyle, sink: Sink): boolean {
    const { tag, attributes } = node;
    const names = classOf(node);
    const isWord = /^m:omath(?:para)?$/.test(tag);
    const isMath = /^(?:mml:)?math$/.test(tag);
    const isDrawn =
      /(?:^|\s)(?:katex(?:-display)?|mwe-math-element|MathJax(?:_Display|_SVG|_CHTML|_SVG_Display)?)(?:\s|$)/.test(
        names,
      ) || tag === 'mjx-container';
    // Wikipedia shows a picture whose replacement text is the source.
    const picture = /\bmwe-math-fallback/.test(names) ? (attributes.alt ?? '') : null;
    if (!isWord && !isMath && !isDrawn && picture === null) return false;

    const source =
      picture ??
      textOf(
        findElement(
          node,
          (element) =>
            element.tag === 'annotation' &&
            /^application\/x-tex$/i.test(element.attributes.encoding ?? ''),
        ) ?? '',
      );
    const image = findElement(node, (element) => /\bmwe-math-fallback/.test(classOf(element)));
    const display =
      attributes.display === 'block' ||
      attributes.display === 'true' ||
      /katex-display|MathJax\w*_Display|fallback-image-display/.test(names) ||
      findElement(node, (element) => /katex-display/.test(classOf(element))) !== null ||
      findElement(node, (element) => element.attributes.display === 'block') !== null;
    const code = source.trim() || (image?.attributes.alt ?? '').trim();
    if (code) this.#formula(code, display, style, sink);
    else {
      const math = findElement(node, (element) => /^(?:mml:)?math$/.test(element.tag)) ?? node;
      this.#equation(readableMath(math), style, sink);
    }
    return true;
  }

  #picture(node: PastedElement, sink: Sink): void {
    const { attributes } = node;
    // The box of a list with things to do, icons, and dots that only count visitors.
    if (attributes['aria-roledescription'] === 'checkbox') return;
    if (Number(attributes.width) <= 1 || Number(attributes.height) <= 1) return;
    if (node.tag === 'svg' && !(parseFloat(attributes.width ?? '') >= 48)) return;
    // An emoji.
    const { alt = '' } = attributes;
    if (/^\p{Extended_Pictographic}/u.test(alt)) return this.#text(alt, {}, sink);
    this.#omit('picture');
  }

  /** Reads a list. In Google Docs, a list inside another is beside the items, not in one. */
  #list(node: PastedElement, style: InlineStyle, sink: Sink, level: number): void {
    const isOrdered = node.tag === 'ol';
    let start = Number(node.attributes.start ?? 1) || 1;
    const isWordOnline = findElement(node, (item) => 'data-listid' in item.attributes) !== null;
    if (level === 1 && !isWordOnline) sink.newList();
    for (const child of node.children) {
      if (!isElement(child)) continue;
      if (/^(?:ul|ol|menu)$/.test(child.tag)) this.#list(child, style, sink, level + 1);
      else if (child.tag === 'li') {
        this.#item(child, this.#styleAt(child, style), sink, level, isOrdered, start);
        start++;
      } else this.#walk(child, style, sink);
    }
  }

  #item(
    node: PastedElement,
    style: InlineStyle,
    sink: Sink,
    level: number,
    isOrdered: boolean,
    start: number,
  ): void {
    // Word on the web has a list of its own for every item, and writes how deep it is.
    const depth = Number(node.attributes['data-aria-level'] ?? node.attributes['aria-level'] ?? 0);
    this.#hasFormatting = true;
    sink.push({
      kind: 'entry',
      level: Math.max(level, depth || 0),
      isOrdered,
      start,
      key: node.attributes['data-listid'] ?? sink.listKey,
      blocks: this.#blocksOf(node, style),
    });
  }

  #table(node: PastedElement, style: InlineStyle, sink: Sink): void {
    const trs: PastedElement[] = [];
    let title: Inline[] | null = null;
    for (const child of node.children) {
      if (!isElement(child)) continue;
      if (child.tag === 'tr') trs.push(child);
      if (child.tag === 'caption') title = inlineOf(this.#blocksOf(child, style));
      if (/^t(?:head|body|foot)$/.test(child.tag)) {
        trs.push(...child.children.filter(isElement).filter(({ tag }) => tag === 'tr'));
      }
    }
    const cellsOf = (row: PastedElement) =>
      row.children.filter(isElement).filter(({ tag }) => tag === 'td' || tag === 'th');
    const isLayout =
      trs.every((row) => cellsOf(row).length <= 1) ||
      node.children.some((child) => findElement(child, ({ tag }) => tag === 'table') !== null);
    if (isLayout) {
      // One column, or tables in a table, only put things in their place.
      for (const cell of trs.flatMap(cellsOf)) {
        for (const block of this.#blocksOf(cell, this.#styleAt(cell, style))) sink.push(block);
      }
      return;
    }

    /** Cells that a joined cell above also covers, by column: how many rows are left. */
    const covered: number[] = [];
    const rows = trs.map((row) => {
      const cells: Inline[][] = [];
      const skipCovered = () => {
        while ((covered[cells.length] ?? 0) > 0) {
          covered[cells.length]!--;
          cells.push([]);
        }
      };
      for (const cell of cellsOf(row)) {
        skipCovered();
        const span = (name: string) =>
          Math.min(Math.max(Number(cell.attributes[name]) || 1, 1), MAX_SPAN);
        const styled = this.#styleAt(cell, style);
        // Pages show the cells of a heading in bold. LaTeX has a line below them.
        if (cell.tag === 'th') styled.bold = false;
        const content = inlineOf(this.#blocksOf(cell, styled));
        const height = span('rowspan');
        for (let column = span('colspan'); column > 0; column--) {
          covered[cells.length] = height - 1;
          cells.push(column === span('colspan') ? content : []);
        }
      }
      skipCovered();
      return cells;
    });
    const filled = rows.filter((row) => row.some((cell) => !isEmpty(cell)));
    const width = Math.max(
      0,
      ...filled.map((row) => row.findLastIndex((cell) => !isEmpty(cell)) + 1),
    );
    if (width === 0) return;
    this.#hasFormatting = true;
    sink.push({
      kind: 'table',
      rows: filled.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? [])),
      caption: title && !isEmpty(title) ? withoutNumber(title) : null,
    });
  }
}

/** Collects blocks, and puts the text between them into paragraphs. */
class Sink {
  readonly #entries: Entry[] = [];
  #paragraph: Inline[] = [];
  #lists = 0;

  /** The last block, if nothing was written after it. */
  get last(): Entry | undefined {
    return isEmpty(this.#paragraph) ? this.#entries.at(-1) : undefined;
  }

  /** The name of the list that items without another name belong to. */
  get listKey(): string {
    return `html ${this.#lists}`;
  }

  newList(): void {
    this.#lists++;
  }

  add(inline: Inline): void {
    this.#paragraph.push(inline);
  }

  /** Takes back an equation that its source follows. */
  dropEquation(): void {
    const index = this.#paragraph.findLastIndex(
      (inline) => inline.kind !== 'text' || inline.text.trim() !== '',
    );
    if (this.#paragraph[index]?.kind === 'equation') this.#paragraph.splice(index, 1);
  }

  push(entry: Entry): void {
    this.endParagraph();
    this.#entries.push(entry);
  }

  endParagraph(): void {
    const parts: Inline[][] = [[]];
    this.#paragraph.forEach((inline, index, all) => {
      // Two line breaks after each other are how many people start a new paragraph.
      const isDouble =
        inline.kind === 'break' &&
        all.slice(index + 1).find((other) => other.kind !== 'text' || other.text.trim() !== '')
          ?.kind === 'break';
      if (isDouble) parts.push([]);
      else parts.at(-1)!.push(inline);
    });
    this.#paragraph = [];
    for (const part of parts) {
      const from = part.findIndex((inline) => !isBlank(inline));
      if (from === -1) continue;
      const to = part.findLastIndex((inline) => !isBlank(inline)) + 1;
      this.#entries.push({ kind: 'paragraph', content: part.slice(from, to) });
    }
  }

  finish(): PastedBlock[] {
    this.endParagraph();
    return joinCaptions(joinLists(this.#entries));
  }
}

const isBlank = (inline: Inline) =>
  inline.kind === 'break' || (inline.kind === 'text' && inline.text.trim() === '');
/** True if a reader would see nothing. */
export const isEmpty = (content: readonly Inline[]) => content.every(isBlank);

/** Finds out which kind of program the text was copied from. */
function sourceOf(root: PastedNode): Pasted['source'] {
  const isMarked = (test: (element: PastedElement) => boolean) => findElement(root, test) !== null;
  const program = (name: RegExp) =>
    isMarked(
      ({ tag, attributes }) =>
        tag === 'meta' &&
        /^(?:generator|progid)$/i.test(attributes.name ?? '') &&
        name.test(attributes.content ?? ''),
    );
  if (isMarked(({ tag }) => tag === 'google-sheets-html-origin') || program(/Excel/))
    return 'spreadsheet';
  const isWriter =
    program(/Word|LibreOffice|OpenOffice/) ||
    isMarked(
      (element) =>
        /^docs-internal-guid/.test(element.attributes.id ?? '') ||
        /\bMso[A-Z]/.test(classOf(element)) ||
        /\bOutlineElement\b/.test(classOf(element)),
    );
  if (!isWriter) return 'page';
  // LibreOffice does not say which of its programs it was. Its text always has paragraphs.
  const isCalc =
    program(/LibreOffice|OpenOffice/) &&
    isMarked(({ tag }) => tag === 'table') &&
    !isMarked(({ tag }) => /^(?:p|h[1-6]|li)$/.test(tag));
  return isCalc ? 'spreadsheet' : 'writer';
}

/** The bullet or number in front of a paragraph in Word. */
function markerOf(paragraph: PastedElement): string {
  const marker = findElement(paragraph, (element) => styleOf(element).get('mso-list') === 'ignore');
  if (marker) return textOf(marker).trim();
  // Some versions only have the condition around it.
  let isInside = false;
  let text = '';
  for (const child of paragraph.children) {
    if (typeof child !== 'string' && !isElement(child)) {
      isInside = /^\[if\s+!supportLists\]/.test(child.comment);
    } else if (isInside) text += textOf(child);
  }
  return text.trim();
}

/** True if the comments after a picture say that it shows an equation of an older Word. */
function isOldEquation(nodes: readonly PastedNode[]): boolean {
  const next = nodes.find((node) => typeof node !== 'string' || node.trim() !== '');
  return (
    next !== undefined &&
    typeof next !== 'string' &&
    !isElement(next) &&
    /ProgID="?Equation/i.test(next.comment)
  );
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };

/** Reads the text of code that is hidden in a comment, where the browser reads nothing. */
function textOfCode(code: string): string {
  return code
    .replace(/^\[if[^\]]*\]>/, '')
    .replace(/<!\[endif\]$/, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (all, decimal, hex, name) => {
      if (name) return ENTITIES[(name as string).toLowerCase()] ?? all;
      const number = decimal ? Number(decimal) : parseInt(hex as string, 16);
      return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : '';
    });
}

/** The text of a formula in MathML without its source in other languages. */
function readableMath(node: PastedNode): string {
  if (typeof node === 'string') return node;
  if (!isElement(node) || HIDDEN.test(node.tag)) return '';
  return node.children.map(readableMath).join('');
}

/** Shortens what can be read of an equation. Word writes its letters as mathematical ones. */
function tidyHint(hint: string): string {
  const text = hint
    .replace(/[\u{1d400}-\u{1d7ff}ℎ]/gu, (char) => char.normalize('NFKC'))
    .replace(/[\u2061-\u2064\u200b]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...text].length > 60 ? `${[...text].slice(0, 57).join('')}...` : text;
}

/** The text of a listing. Some pages have one element for each line of it. */
function codeOf(node: PastedNode): string {
  if (typeof node === 'string') return node.replace(/\r\n?/g, '\n').replaceAll('\u00a0', ' ');
  if (!isElement(node) || HIDDEN.test(node.tag)) return '';
  if (node.tag === 'br') return '\n';
  const text = node.children.map(codeOf).join('');
  return node.tag !== 'pre' && BLOCK.test(node.tag) && !text.endsWith('\n') ? `${text}\n` : text;
}

/** Checks the address of a link. Returns null for places in the page, files and scripts. */
export function linkAddress(href: string): string | null {
  // Browsers ignore these characters in an address.
  const address = href.replace(/\p{Cc}/gu, '').trim();
  if (!/^(?:https?:\/\/[^/\s]|mailto:[^?\s])/i.test(address)) return null;
  if (address.length > 2000 || /\p{Cs}/u.test(address)) return null;
  return address.replace(/[^\x21-\x7e]|[\\{}^`"<>|$]/gu, encodeURIComponent);
}

/** Puts all text of some blocks into one paragraph, for places that can hold only that. */
export function inlineOf(blocks: readonly PastedBlock[]): Inline[] {
  const parts = blocks.map((block): Inline[] => {
    switch (block.kind) {
      case 'paragraph':
      case 'heading':
        return block.content;
      case 'quote':
        return inlineOf(block.blocks);
      case 'code':
        return [{ kind: 'text', text: block.text, style: { mono: true } }];
      case 'list':
        return inlineOf(block.items.flat());
      case 'table':
        return block.rows.flat().flatMap((cell) => [...cell, space()]);
    }
  });
  return parts.flatMap((part, index) => (index === 0 ? part : [space(), ...part]));
}

const space = (): Inline => ({ kind: 'text', text: ' ', style: {} });

/** Puts items that follow each other into lists, and deeper items into lists of their own. */
function joinLists(entries: readonly Entry[]): PastedBlock[] {
  const blocks: PastedBlock[] = [];
  /** The lists around the next item, from the outside to the inside. */
  let open: { list: PastedList; level: number }[] = [];
  let key = '';
  for (const entry of entries) {
    if (entry.kind !== 'entry') {
      blocks.push(entry);
      open = [];
      continue;
    }
    const { level, isOrdered, start } = entry;
    // Deeper items can have a name of their own in Word.
    if (entry.key !== key && level <= (open[0]?.level ?? 0)) open = [];
    if (open.length === 0) key = entry.key;
    while (open.length > 1 && open.at(-1)!.level > level) open.pop();
    // The copied part can start with a deeper item than the ones after it.
    if (open.length === 1 && open[0]!.level > level) open[0]!.level = level;
    const inner = open.at(-1);
    if (inner?.level === level && inner.list.isOrdered === isOrdered) {
      inner.list.items.push(entry.blocks);
      continue;
    }
    if (inner?.level === level) open.pop();
    const list: PastedList = { kind: 'list', isOrdered, start, items: [entry.blocks] };
    const around = open.at(-1)?.list.items.at(-1) ?? blocks;
    around.push(list);
    open.push({ list, level });
  }
  return blocks;
}

/** Gives a table the caption that Word has as a paragraph above or below it. */
function joinCaptions(blocks: PastedBlock[]): PastedBlock[] {
  const used = new Set<PastedBlock>();
  blocks.forEach((block, index) => {
    if (block.kind !== 'table' || block.caption) return;
    const caption = [blocks[index - 1], blocks[index + 1]].find(
      (other): other is Extract<PastedBlock, { kind: 'paragraph' }> =>
        other?.kind === 'paragraph' && other.isCaption === true && !used.has(other),
    );
    if (!caption) return;
    const content = withoutNumber(caption.content);
    if (isEmpty(content)) return;
    block.caption = content;
    used.add(caption);
  });
  return blocks.filter((block) => !used.has(block));
}

/** Removes "Table 1:", "Tabelle 1:" and so on from a caption, because LaTeX writes it. */
function withoutNumber(content: readonly Inline[]): Inline[] {
  let text = '';
  let count = 0;
  for (const inline of content) {
    if (inline.kind !== 'text') break;
    text += inline.text;
    count++;
  }
  const label = /^\s*tab\p{L}*\.?\s*(?:[A-Z\d]+[.-])*\d+\s*[.:–—-]?\s*/iu.exec(text);
  if (!label) return [...content];
  let left = label[0].length;
  const cut = content.slice(0, count).map((inline): Inline => {
    if (inline.kind !== 'text') return inline;
    const rest = inline.text.slice(left);
    left = Math.max(0, left - inline.text.length);
    return { ...inline, text: rest };
  });
  return [...cut, ...content.slice(count)];
}
