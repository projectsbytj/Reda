/**
 * Puts copied text with its formatting into a document.
 *
 * readPasted.ts reads the text and writePasted.ts writes it as LaTeX. This file looks at the
 * place of the cursor: what can go there, and what has to be around it. It only calculates
 * changes, so one Ctrl+Z takes everything back.
 */

import { protectBrackets } from './listing.ts';
import { keepCharacters, type DocumentFonts } from './characters.ts';
import { findCommands, preambleOf } from './commands.ts';
import {
  loadHyperref,
  loadPackage,
  missingBreaksAfter,
  missingBreaksBefore,
} from './insertFloat.ts';
import type { InlineStyle, LeftOut, Pasted, PastedBlock } from './readPasted.ts';
import { isEmpty } from './readPasted.ts';
import {
  captionAt,
  isFloat,
  isCode,
  replaceVisible,
  textPosition,
  type TextChange,
  type TextEdit,
} from './visualEdits.ts';
import { scanLatex, type LatexNode, type ListNode, type Range } from './scanLatex.ts';
import { PasteWriter, plainText, type InlinePlace } from './writePasted.ts';

/** What the settings of the document say about pasted text. */
export interface PasteSettings {
  /** All packages that are loaded somewhere. */
  packages: ReadonlySet<string>;
  /** The highest heading: 0 for \chapter, 1 for \section, null if the class has none. */
  topLevel: 0 | 1 | null;
  /** True if the text has two columns, where LaTeX has no tables over several pages. */
  isTwoColumn: boolean;
}

const WITH_CHAPTERS =
  /^(?:(?:ext)?(?:report|book)|scr(?:reprt|book)|memoir|tufte-book|ctex(?:rep|book))$/;
const WITHOUT_HEADINGS = /^(?:beamer|(?:ext)?letter|scrlttr2|standalone|minimal)$/;
const TWO_COLUMNS = /^(?:IEEEtran|acmart|sig-alternate|revtex4.*)$/;
/** Packages and classes that load others. */
const INCLUDED: Record<string, string[]> = {
  mathtools: ['amsmath'],
  beamer: ['hyperref', 'amsmath', 'amssymb'],
  'unicode-math': ['amsmath', 'amssymb'],
};

/**
 * Reads the settings that matter for pasted text.
 *
 * @param sources The texts of all files of the document.
 */
export function readPasteSettings(sources: readonly string[]): PasteSettings {
  const packages = new Set<string>();
  let documentClass = '';
  let hasChapters = false;
  let isTwoColumn = false;
  for (const text of sources) {
    const names = /^(?:usepackage|RequirePackage|documentclass|chapter|twocolumn)$/;
    for (const { name, args, optional } of findCommands(text, names)) {
      const values = args[0]
        ? text
            .slice(args[0].from, args[0].to)
            .split(',')
            .map((value) => value.trim())
        : [];
      if (name === 'chapter') hasChapters = true;
      else if (name === 'documentclass') {
        documentClass ||= values[0] ?? '';
        const options = optional ? text.slice(optional.from, optional.to) : '';
        isTwoColumn ||= /\btwocolumn\b/.test(options) || TWO_COLUMNS.test(documentClass);
      } else if (name === 'twocolumn') isTwoColumn = true;
      else for (const value of values) packages.add(value);
      if (name !== 'chapter') {
        for (const value of values) INCLUDED[value]?.forEach((other) => packages.add(other));
      }
    }
  }
  const topLevel = WITHOUT_HEADINGS.test(documentClass)
    ? null
    : hasChapters || WITH_CHAPTERS.test(documentClass)
      ? 0
      : 1;
  return { packages, topLevel, isTwoColumn };
}

/** The edit, and a sentence about what is different from the original. */
export interface PasteResult {
  edit: TextEdit;
  message: string | null;
}

/** Everything that decides how the text is written, besides the text and the place. */
export interface PasteOptions {
  settings: PasteSettings;
  fonts: DocumentFonts;
  /** The plain text of the clipboard. It says whether there is a space at the edges. */
  plain: string;
}

/**
 * Pastes text with its formatting.
 *
 * @returns Null where the text itself is wanted, such as in opened code or a formula.
 */
export function pasteFormatted(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  pasted: Pasted,
  { settings, fonts, plain }: PasteOptions,
): PasteResult | null {
  if (isCode(nodes, selection.from) || isCode(nodes, selection.to)) return null;
  // First without the selected text, so that the place is the one where the new text goes.
  const start = textPosition(nodes, selection.from);
  const removed =
    selection.from === selection.to
      ? { changes: [], cursor: start }
      : replaceVisible(text, nodes, { from: start, to: Math.max(start, selection.to) });
  const base = apply(text, removed.changes);
  const parts = removed.changes.length > 0 ? scanLatex(base) : nodes;
  const place = findPlace(base, parts, removed.cursor ?? start, pasted.blocks);
  if (!place) return null;

  const preamble = preambleOf(text);
  const head = preamble && text.slice(0, preamble.to);
  const loads = new Map<string, TextChange>();
  const usePackage = (name: string) => {
    if (name === 'longtable' && settings.isTwoColumn) return false;
    if (settings.packages.has(name) || loads.has(name)) return true;
    if (name === 'amssymb' && fonts.hasSymbols) return true;
    if (!head) return false;
    const load = name === 'hyperref' ? loadHyperref(head) : loadPackage(head, name);
    if (load) loads.set(name, load);
    // Without a change, the settings of the open file have it already.
    return load !== null || /\\documentclass/.test(head);
  };
  let tables = 0;
  const writer = new PasteWriter({
    topLevel: settings.topLevel,
    levelAbove: place.levelAbove ?? (preamble ? (settings.topLevel ?? 1) - 1 : null),
    listDepth: place.lists.length,
    numberedDepth: place.lists.filter(({ name }) => name === 'enumerate').length,
    styles: place.styles,
    usePackage,
    tableLabel: () => {
      do tables++;
      while (text.includes(`{tab:table-${tables}}`));
      return `tab:table-${tables}`;
    },
  });
  const code = write(base, parts, place, pasted.blocks, writer, plain);
  const listing = captionAt(parts, place.at)?.figure;
  if (listing?.kind === 'listing' && place.inline) {
    // Here replaceVisible adds the braces that such a caption needs.
    if (!listing.isCaptionBraced) return null;
    const insert = protectBrackets(code.insert);
    code.cursor += insert.length - code.insert.length;
    code.insert = insert;
  }
  if (!code.insert.trim()) return null;

  const { at } = place;
  const after = base.slice(0, at) + code.insert + base.slice(at);
  const body = difference(text, after, at + code.insert.length);
  const added = joinChanges([...loads.values()]);
  const shift = added.reduce((sum, { insert }) => sum + insert.length, 0);
  const edit = keepCharacters(
    text,
    { changes: [...added, ...body], cursor: at + code.cursor + shift },
    { ...fonts, hasSymbols: fonts.hasSymbols || loads.has('amssymb') },
  );
  return { edit, message: describe(pasted, writer.equations, place.inline !== null) };
}

/** Where the text goes, and what is allowed there. */
interface PastePlace {
  at: number;
  /** Not null if only a part of a sentence fits there. */
  inline: InlinePlace | null;
  styles: Set<keyof InlineStyle>;
  /** The lists around it, from the outside to the inside. */
  lists: ListNode[];
  levelAbove: number | null;
}

function findPlace(
  text: string,
  nodes: readonly LatexNode[],
  position: number,
  blocks: readonly PastedBlock[],
): PastePlace | null {
  let at = textPosition(nodes, position);
  for (const node of nodes) {
    if (node.kind !== 'frame') continue;
    if (node.part === 'end') at = Math.min(at, node.from);
    else if (at < node.to) {
      if (!/\\begin\s*\{document\}$/.test(text.slice(0, node.to))) return null;
      at = node.to;
    }
  }
  if (isCode(nodes, at)) return null;

  const isInside = ({ from, to }: Range) => from <= at && at <= to;
  const stylesAround = () =>
    nodes.flatMap((node) =>
      node.kind === 'style' && node.style !== 'version' && isInside(node.inner) ? [node] : [],
    );
  const isOneParagraph = blocks.length === 1 && blocks[0]!.kind === 'paragraph';
  const isLine = nodes.some(
    (node) =>
      (node.kind === 'heading' && isInside(node.inner)) ||
      (isFloat(node) && node.caption !== null && isInside(node.caption)),
  );
  if (!isOneParagraph && !isLine) {
    // At the edge of a bold word, paragraphs go beside it instead of into it.
    for (let inner = stylesAround().at(-1); inner; inner = stylesAround().at(-1)) {
      if (at === inner.inner.to) at = inner.to;
      else if (at === inner.inner.from) at = inner.from;
      else break;
    }
  }
  const around = stylesAround();
  const styles = new Set(around.map(({ style }) => style as keyof InlineStyle));
  const heading = nodes.findLast((node) => node.kind === 'heading' && node.to <= at);
  return {
    at,
    inline: isLine ? 'line' : around.length > 0 ? 'heading' : null,
    styles,
    lists: nodes.filter(
      (node): node is ListNode =>
        node.kind === 'list' && node.begin.to <= at && at <= node.end.from,
    ),
    levelAbove: heading?.kind === 'heading' ? heading.level : null,
  };
}

/** Writes the text with the line breaks around it. The cursor counts from its start. */
function write(
  text: string,
  nodes: readonly LatexNode[],
  { at, inline, lists }: PastePlace,
  blocks: readonly PastedBlock[],
  writer: PasteWriter,
  plain: string,
): { insert: string; cursor: number } {
  const [first] = blocks;
  const last = blocks.at(-1);
  if (inline !== null || (blocks.length === 1 && first?.kind === 'paragraph' && !isApart(at))) {
    const code = writer.line(blocks, inline ?? 'body');
    const start = /^[ \t\u00a0]/.test(plain) && /\S/.test(text[at - 1] ?? ' ') ? ' ' : '';
    const end = /[ \t\u00a0]$/.test(plain) && !/\s/.test(text[at] ?? '') ? ' ' : '';
    const insert = start + code + end;
    return { insert, cursor: insert.length };
  }

  /** True if something that needs its own lines is directly at a position. */
  function isApart(position: number): boolean {
    return nodes.some(
      (node) =>
        (node.from === position || node.to === position) &&
        (['frame', 'heading', 'list', 'block', 'figure', 'table', 'listing'].includes(node.kind) ||
          (node.kind === 'math' && node.display)),
    );
  }

  const list = lists.at(-1);
  if (list && list.name !== 'description' && blocks.length === 1 && first?.kind === 'list') {
    const index = list.items.findLastIndex(({ marker }) => marker.to <= at);
    const item = list.items[index];
    const end = list.items[index + 1]?.marker.from ?? list.end.from;
    if (item && text.slice(at, end).trim() === '') {
      // More items for the same list, as in Word. The first one fills an empty item.
      const space = /^[ \t]*/.exec(text.slice(item.marker.from, item.marker.to))![0];
      const separator = `\n${space}\\item `;
      const isEmptyItem = text.slice(item.marker.to, at).trim() === '';
      const insert = (isEmptyItem ? '' : separator) + writer.items(first).join(separator);
      return { insert, cursor: insert.length };
    }
  }

  const code = writer.blocks(blocks);
  const isText = (block: PastedBlock | undefined) => block?.kind === 'paragraph';
  const isBefore = !isText(first) || isApart(at);
  const isAfter = !isText(last) || isApart(at);
  const before = isBefore ? '\n'.repeat(missingBreaksBefore(text.slice(0, at))) : '';
  const rest = text.slice(at);
  // The cursor goes to a new line at the end. Directly after a table, it would be in its caption.
  const isEnd = /^\s*(?:$|\\end\s*\{document\})/.test(rest) && lists.length === 0;
  const after = isAfter ? '\n'.repeat(isEnd ? 2 : missingBreaksAfter(rest)) : '';
  const insert = before + code + after;
  return { insert, cursor: insert.length };
}

/** Applies sorted changes to a text. */
function apply(text: string, changes: readonly TextChange[]): string {
  let result = '';
  let at = 0;
  for (const { from, to, insert } of changes) {
    result += text.slice(at, from) + insert;
    at = to;
  }
  return result + text.slice(at);
}

/**
 * Finds the one change that turns a text into another.
 *
 * @param end Where the new part ends in the new text. What follows it was there before.
 */
function difference(old: string, now: string, end: number): TextChange[] {
  let to = 0;
  const most = Math.min(old.length, now.length - end);
  while (to < most && old[old.length - 1 - to] === now[now.length - 1 - to]) to++;
  let from = 0;
  const limit = Math.min(old.length - to, now.length - to);
  while (from < limit && old[from] === now[from]) from++;
  return [{ from, to: old.length - to, insert: now.slice(from, now.length - to) }];
}

/** Sorts changes, and joins those at the same place. */
function joinChanges(changes: TextChange[]): TextChange[] {
  const joined: TextChange[] = [];
  for (const change of changes.sort((a, b) => a.from - b.from)) {
    const last = joined.at(-1);
    if (last?.from === change.from) last.insert += change.insert;
    else joined.push({ ...change });
  }
  return joined;
}

const PLURALS: Partial<Record<LeftOut, string>> = { 'table of contents': 'tables of contents' };

/** Says what was not pasted, or not as in the original. Null if nothing is missing. */
function describe(pasted: Pasted, equations: number, isInline: boolean): string | null {
  const sentences: string[] = [];
  const parts = [...pasted.leftOut].map(([what, count]) =>
    count === 1 ? `1 ${what}` : `${count} ${PLURALS[what] ?? `${what}s`}`,
  );
  if (parts.length > 0) {
    const list =
      parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]!;
    const total = [...pasted.leftOut.values()].reduce((sum, count) => sum + count, 0);
    sentences.push(`${list} ${total === 1 ? 'was' : 'were'} not pasted.`);
  }
  if (equations > 0) {
    sentences.push(
      equations === 1
        ? '1 equation is missing. Its place is marked with TODO.'
        : `${equations} equations are missing. Their places are marked with TODO.`,
    );
  }
  if (isInline && pasted.blocks.some(({ kind }) => kind !== 'paragraph')) {
    sentences.push('Headings, lists and tables became normal text, because they do not fit here.');
  }
  if (pasted.hasStrike) sentences.push('Crossed-out text was pasted without the line.');
  return sentences.length > 0 ? sentences.join(' ') : null;
}

/**
 * Returns the cells of a copied text that is nothing but a table, as plain text.
 *
 * Word writes a cell with several paragraphs on several lines of its plain text, so the cells
 * cannot be read from there.
 *
 * @returns Null if there is other text, or if the cells have more than text in them.
 */
export function plainCells({ blocks, leftOut }: Pasted): string[][] | null {
  const [table] = blocks;
  if (table?.kind !== 'table' || blocks.length > 1 || table.caption || leftOut.size > 0)
    return null;
  const isPlain = table.rows
    .flat(2)
    .every((inline) => isEmpty([inline]) || (inline.kind === 'text' && !inline.style.href));
  return isPlain ? table.rows.map((row) => row.map(plainText)) : null;
}
