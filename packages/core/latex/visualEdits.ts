/**
 * The editing rules of the visual view: what a key or a button does to the LaTeX text.
 *
 * The user sees formatted text and not the commands around it. These functions make sure
 * that an edit never leaves half a command behind, for example a "}" without its
 * "\textbf{". They only calculate changes; the editor applies them, so undo works.
 */

import { protectBrackets, type ListingNode } from './listing.ts';
import {
  scanLatex,
  withoutLines,
  type FigureNode,
  type HeadingNode,
  type LatexNode,
  type ListName,
  type ListNode,
  type MathNode,
  type Range,
  type StyleNode,
  type TextStyle,
} from './scanLatex.ts';
import type { TableNode } from './tableGrid.ts';

export interface TextChange extends Range {
  insert: string;
}

/** Changes to the text, and where the cursor goes. */
export interface TextEdit {
  /** Positions refer to the text before the edit. They are sorted and never overlap. */
  changes: TextChange[];
  /** Cursor in the new text. Without it, the selection just moves along. */
  cursor?: number;
}

/** What the toolbar shows for the cursor. */
export interface TextContext {
  /** Heading level, or null for normal text. */
  heading: number | null;
  styles: TextStyle[];
  list: ListName | null;
}

const COMMAND_OF_STYLE: Record<TextStyle, string> = {
  bold: 'textbf',
  italic: 'textit',
  underline: 'underline',
  mono: 'texttt',
  smallcaps: 'textsc',
  raised: 'textsuperscript',
  lowered: 'textsubscript',
  version: 'onlyin',
};
const COMMAND_OF_LEVEL = ['chapter', 'section', 'subsection', 'subsubsection', 'paragraph'];

const remove = (from: number, to: number): TextChange => ({ from, to, insert: '' });
const insertAt = (at: number, insert: string): TextChange => ({ from: at, to: at, insert });
const contains = (outer: Range, inner: Range) => outer.from <= inner.from && inner.to <= outer.to;
const overlaps = (a: Range, b: Range) => a.from < b.to && b.from < a.to;
const isBlank = (text: string) => text.trim() === '';

type EditRule<T> = (text: string, nodes: readonly LatexNode[], range: Range) => T;

/**
 * Runs an editing rule on the text without its notes, because nobody sees their lines: joining
 * two paragraphs, for example, must not join the second one with the note above it.
 *
 * keepNotes in notes.ts gives notes that lose their lines this way a new place.
 */
function besideNotes<T extends TextEdit | null>(
  text: string,
  nodes: readonly LatexNode[],
  range: Range,
  rule: EditRule<T>,
): T {
  const notes = nodes.filter((node) => node.kind === 'comment' && node.isNote);
  if (notes.length === 0) return rule(text, nodes, range);
  const bare = withoutLines(text, notes);
  const [from, to] = [bare.toBare(range.from), bare.toBare(range.to)];
  const edit = rule(bare.text, scanLatex(bare.text), { from, to: Math.max(from, to) });
  if (!edit) return edit;
  // An insertion between a note and the paragraph above it belongs below the note.
  const changes = edit.changes.map((change) => {
    const isInsertion = change.from === change.to;
    const start = bare.toFull(change.from, 'after');
    return { ...change, from: start, to: isInsertion ? start : bare.toFull(change.to, 'before') };
  });
  if (edit.cursor === undefined) return { ...edit, changes };
  let cursor = edit.cursor;
  for (const [index, place] of bare.places.entries()) {
    // One inside a deleted part is deleted with it here.
    if (edit.changes.some((change) => change.from < place && place < change.to)) continue;
    const before = edit.changes.filter((change) => change.to <= place && change.from < place);
    if (positionAfter(before, place) <= edit.cursor)
      cursor += notes[index]!.to + 1 - notes[index]!.from;
  }
  return { ...edit, changes, cursor };
}

/** Calculates where a position of the old text is in the new text, after insertions there. */
function positionAfter(changes: readonly TextChange[], position: number): number {
  let result = position;
  for (const { from, to, insert } of changes) {
    if (from <= position) result += insert.length - (Math.min(to, position) - from);
  }
  return result;
}

/** True when a text ends with a command whose name a following letter would change. */
function endsWithCommand(text: string): boolean {
  return /(?:^|[^\\])(?:\\\\)*\\[a-zA-Z]+$/.test(text);
}

/**
 * The last step of every edit: keeps commands and letters apart.
 *
 * Removing the bold in "\item\textbf{a}", for example, would otherwise give "\itema".
 */
function tidy(text: string, nodes: readonly LatexNode[], original: TextEdit): TextEdit {
  const edit = protectListingCaptions(nodes, keepFiguresApart(text, nodes, original));
  // Changes that touch each other are joined, so each one has unchanged text around it.
  const changes: TextChange[] = [];
  for (const change of edit.changes) {
    const last = changes.at(-1);
    if (last && last.to === change.from) {
      last.to = change.to;
      last.insert += change.insert;
    } else changes.push({ ...change });
  }

  let cursor = edit.cursor;
  let shift = 0;
  for (const change of changes) {
    const start = change.from + shift;
    const before = text.slice(Math.max(0, change.from - 40), change.from);
    const after = text[change.to] ?? '';
    if (endsWithCommand(before) && /^[a-zA-Z]/.test(change.insert + after)) {
      change.insert = ` ${change.insert}`;
      if (cursor !== undefined && cursor >= start) cursor++;
    }
    if (endsWithCommand(change.insert) && /^[a-zA-Z]/.test(after)) {
      if (cursor !== undefined && cursor >= start + change.insert.length) cursor++;
      change.insert += ' ';
    }
    shift += change.insert.length - (change.to - change.from);
  }
  // Deleting a line break that has to be there changes nothing, and undo should not see it.
  const real = changes.filter(({ from, to, insert }) => text.slice(from, to) !== insert);
  return { changes: real, ...(cursor !== undefined && { cursor }) };
}

/**
 * Keeps the caption of a listing one option: it needs braces around it as soon as it has a
 * comma, and brackets in it need braces too.
 */
function protectListingCaptions(nodes: readonly LatexNode[], original: TextEdit): TextEdit {
  let { changes, cursor } = original;
  for (const node of nodes) {
    if (node.kind !== 'listing' || !node.caption) continue;
    const { from, to } = node.caption;
    const isInside = (change: TextChange) => from <= change.from && change.to <= to;
    if (!changes.some(isInside)) continue;
    let added = 0;
    changes = changes.map((change) => {
      if (!isInside(change)) return change;
      const insert = protectBrackets(change.insert);
      added += insert.length - change.insert.length;
      return { ...change, insert };
    });
    // The cursor of an edit with new text is behind that text.
    if (cursor !== undefined) cursor += added;
    if (node.isCaptionBraced) continue;
    const first = changes.findIndex(isInside);
    const last = changes.findLastIndex(isInside);
    changes = [
      ...changes.slice(0, first),
      insertAt(from, '{'),
      ...changes.slice(first, last + 1),
      insertAt(to, '}'),
      ...changes.slice(last + 1),
    ];
    if (cursor !== undefined) cursor += 1;
  }
  return { changes, ...(cursor !== undefined && { cursor }) };
}

/**
 * Keeps figures on lines of their own, because text beside one would become part of the
 * paragraph in the PDF, and the picture could not be shown anymore.
 */
function keepFiguresApart(
  text: string,
  nodes: readonly LatexNode[],
  { changes: original, cursor: oldCursor }: TextEdit,
): TextEdit {
  const changes = original.map((change) => ({ ...change }));
  let cursor = oldCursor;
  /** The new text between two positions, which must not be inside a change. */
  const newText = (from: number, to: number) => {
    let result = '';
    let at = from;
    for (const change of changes) {
      if (change.from < from || change.to > to) continue;
      result += text.slice(at, change.from) + change.insert;
      at = change.to;
    }
    return result + text.slice(at, to);
  };
  for (const figure of nodes) {
    if (!isFloat(figure)) continue;
    if (changes.some((change) => contains(change, figure) && change.from < change.to)) continue;
    const before = changes.findLast(({ to }) => to <= figure.from);
    // A change that is not directly beside the figure cannot bring text next to it.
    if (before && isBlank(text.slice(before.to, figure.from))) {
      const line = newText(0, figure.from).split('\n').at(-1)!;
      if (!isBlank(line)) before.insert += '\n\n';
    }
    const after = changes.find((change) => change.from >= figure.to && change !== before);
    if (after && isBlank(text.slice(figure.to, after.from))) {
      const line = newText(figure.to, text.length).split('\n')[0]!;
      if (!isBlank(line)) {
        const start = positionAfter(changes.slice(0, changes.indexOf(after)), after.from);
        if (cursor !== undefined && cursor >= start) cursor += 2;
        after.insert = `\n\n${after.insert}`;
      }
    }
  }
  return { changes, ...(cursor !== undefined && { cursor }) };
}

/** The line around a position, without its line break. */
function lineAt(text: string, position: number): Range {
  const from = text.lastIndexOf('\n', position - 1) + 1;
  const end = text.indexOf('\n', position);
  return { from, to: end === -1 ? text.length : end };
}

/** Moves back over spaces and line breaks. */
function skipSpaceBack(text: string, position: number): number {
  let result = position;
  while (result > 0 && /\s/.test(text[result - 1]!)) result--;
  return result;
}

/** The hidden code before and after the visible contents of a node. */
function wrapping(node: LatexNode): { open: Range; close: Range } | null {
  if (node.kind === 'style' || node.kind === 'heading') {
    return {
      open: { from: node.from, to: node.inner.from },
      close: { from: node.inner.to, to: node.to },
    };
  }
  if (node.kind === 'list' || node.kind === 'block') return { open: node.begin, close: node.end };
  if (isFloat(node) && node.caption) {
    return {
      open: { from: node.from, to: node.caption.from },
      close: { from: node.caption.to, to: node.to },
    };
  }
  return null;
}

/** The parts that can have a caption. */
export type FloatNode = FigureNode | TableNode | ListingNode;

/** True for the parts with a caption: only the caption is text, and the rest is drawn. */
export function isFloat(node: LatexNode): node is FloatNode {
  return node.kind === 'figure' || node.kind === 'table' || node.kind === 'listing';
}

/** True for parts that are drawn as one thing, which can only be deleted completely. */
function isAtom(node: LatexNode): boolean {
  return (
    node.kind === 'symbol' ||
    node.kind === 'chip' ||
    node.kind === 'math' ||
    (isFloat(node) && !node.caption)
  );
}

/** Finds the figure whose caption contains a position, or is directly next to it. */
export function captionAt(
  nodes: readonly LatexNode[],
  position: number,
): { figure: FloatNode; caption: Range } | null {
  for (const node of nodes) {
    if (!isFloat(node) || !node.caption) continue;
    if (node.from <= position && position <= node.to)
      return { figure: node, caption: node.caption };
  }
  return null;
}

/** True inside the code of a figure, but not in its caption or at its edges. */
export function isFigureCode({ from, to, caption }: FloatNode, position: number): boolean {
  const isInCaption = caption && caption.from <= position && position <= caption.to;
  return from < position && position < to && !isInCaption;
}

/** True where the code itself is visible, so that typing must not be changed. */
export function isCode(nodes: readonly LatexNode[], position: number): boolean {
  return nodes.some(
    (node) =>
      (node.kind === 'comment' && !node.isNote && node.from < position && position <= node.to) ||
      ((isAtom(node) || node.kind === 'frame') && node.from < position && position < node.to) ||
      (isFloat(node) && isFigureCode(node, position)),
  );
}

/**
 * Moves a position to where text may be written: never before a bullet, because that text
 * would belong to the item above it, or to none. The same goes for the start of a heading,
 * where it would become a paragraph above it. In a figure, only the caption is text.
 */
export function textPosition(nodes: readonly LatexNode[], position: number): number {
  // The lines of a note are hidden, so a cursor there looks like one in the line below them.
  const note = nodes.find(
    (node) =>
      node.kind === 'comment' && node.isNote && node.from <= position && position <= node.to,
  );
  if (note) return textPosition(nodes, note.to + 1);
  const caption = captionAt(nodes, position)?.caption;
  if (caption) return Math.min(Math.max(position, caption.from), caption.to);
  for (const node of nodes) {
    if (node.kind === 'heading' && node.from <= position && position < node.inner.from) {
      return node.inner.from;
    }
    if (node.kind !== 'list') continue;
    if (node.begin.from < position && position < node.begin.to) {
      return textPosition(nodes, node.begin.to);
    }
    const item = node.items.find(({ marker }) => marker.from <= position && position < marker.to);
    if (item) return item.marker.to;
  }
  return position;
}

/** Describes the formatting at the cursor. */
export function contextAt(nodes: readonly LatexNode[], position: number): TextContext {
  const context: TextContext = { heading: null, styles: [], list: null };
  for (const node of nodes) {
    if (node.kind === 'list' && node.begin.to <= position && position <= node.end.from) {
      context.list = node.name; // a later match is further inside
    }
    if (node.kind !== 'style' && node.kind !== 'heading') continue;
    if (position < node.inner.from || position > node.inner.to) continue;
    if (node.kind === 'heading') context.heading = node.level;
    else context.styles.push(node.style);
  }
  return context;
}

/**
 * Deletes what is visible in a range and keeps the code that is still needed.
 *
 * Deleting from the middle of a bold word into the next sentence, for example, must keep
 * both the "\textbf{" and its "}".
 */
function visibleRanges(text: string, nodes: readonly LatexNode[], range: Range): Range[] {
  const keep: Range[] = [];
  for (const node of nodes) {
    if (node.from > range.to || node.to < range.from) continue;
    if (node.kind === 'frame') {
      keep.push(node);
      continue;
    }
    if (node.kind === 'comment') {
      // Without its line break, a comment would swallow the next line.
      if (range.from > node.from && text[node.to] === '\n') {
        keep.push({ from: node.to, to: node.to + 1 });
      }
      continue;
    }
    if (contains(range, node)) continue;
    const pair = wrapping(node);
    if (pair) keep.push(pair.open, pair.close);
    else if (overlaps(range, node)) keep.push(node);
    if (node.kind === 'list') {
      const covered = node.items.filter(({ marker }) => contains(range, marker));
      for (const { marker } of node.items)
        if (!covered.some((c) => c.marker === marker)) keep.push(marker);
      // LaTeX does not allow text in a list before the first \item.
      const last = covered.at(-1);
      if (last && last === node.items[covered.length - 1]) keep.push(last.marker);
    }
  }

  const result: Range[] = [];
  let from = range.from;
  for (const piece of keep.sort((a, b) => a.from - b.from)) {
    if (piece.to <= from || piece.from >= range.to) continue;
    if (piece.from > from) result.push({ from, to: piece.from });
    from = Math.max(from, piece.to);
  }
  if (from < range.to) result.push({ from, to: range.to });
  return result;
}

/** Calculates what Backspace does. Returns null when there is nothing to delete. */
function backspaceEdit(
  text: string,
  nodes: readonly LatexNode[],
  position: number,
): TextEdit | null {
  let at = position;
  // Each round passes one hidden piece of code, until something visible is found.
  for (;;) {
    const heading = nodes.find(
      (node): node is HeadingNode => node.kind === 'heading' && node.inner.from === at,
    );
    if (heading) return unwrap(heading);
    for (const node of nodes) {
      if (node.kind !== 'list') continue;
      const index = node.items.findIndex(({ marker }) => marker.to === at);
      if (index >= 0) return removeBullet(text, node, index);
    }
    const before = nodes.find((node) => {
      const pair = wrapping(node);
      return pair ? pair.open.to === at || pair.close.to === at : node.to === at;
    });
    if (!before || before.kind === 'comment') break;
    if (before.kind === 'frame') return null;
    if (isAtom(before) && !isFloat(before)) {
      return { changes: [remove(before.from, before.to)], cursor: before.from };
    }
    if (before.kind === 'list' || before.kind === 'block') return moveBack(text, nodes, at);
    if (isFloat(before)) {
      const { caption, to } = before;
      // Before the caption there is only the picture, which the editor selects first.
      if (!caption || at !== to) return null;
      at = caption.to;
      if (caption.from === caption.to) return null;
      continue;
    }
    const { inner } = before as StyleNode | HeadingNode;
    if (inner.from === inner.to) {
      return { changes: [remove(before.from, before.to)], cursor: before.from };
    }
    at = at === inner.from ? before.from : inner.to;
  }
  if (at === 0) return null;

  const start = skipSpaceBack(text, at);
  if (text.slice(start, at).includes('\n')) return joinLines(text, nodes, start, at);
  // One visible character can consist of several code units, for example an emoji.
  const recent = [...new Intl.Segmenter().segment(text.slice(Math.max(0, at - 40), at))];
  const from = at - (recent.at(-1)?.segment.length ?? 1);
  return { changes: [remove(from, at)], cursor: from };
}

/** Joins a line with the visible text before it. */
function joinLines(
  text: string,
  nodes: readonly LatexNode[],
  start: number,
  at: number,
): TextEdit | null {
  const rest = text.slice(at, lineAt(text, at).to);
  const before = nodes.find(
    (node) =>
      node.to === start ||
      ((node.kind === 'list' || node.kind === 'block') && node.begin.to === start),
  );
  if (before?.kind === 'frame') {
    // Keep the first line of the document on its own line.
    const first = start + 1;
    return first < at ? { changes: [remove(first, at)], cursor: first } : null;
  }
  const isBoundary =
    before && before.kind !== 'style' && before.kind !== 'symbol' && before.kind !== 'chip';
  if (isBoundary) {
    // An empty line after it can go, but text must not move into a list or a heading.
    if (isBlank(rest) && before.kind !== 'comment' && at < text.length) {
      return { changes: [remove(start, at)], cursor: moveBack(text, nodes, start).cursor };
    }
    return moveBack(text, nodes, start);
  }
  const isParagraphBreak = text.slice(start, at).split('\n').length > 2;
  // A single line break counts as a space in LaTeX, so the words must stay apart.
  const insert = isParagraphBreak || isBlank(rest) ? '' : ' ';
  return { changes: [{ from: start, to: at, insert }], cursor: start + insert.length };
}

/** Only moves the cursor, to the end of the visible text before a boundary. */
function moveBack(
  text: string,
  nodes: readonly LatexNode[],
  position: number,
): { changes: TextChange[]; cursor: number } {
  let at = position;
  for (;;) {
    const before = nodes.find((node) => {
      const pair = wrapping(node);
      return pair && (pair.close.to === at || (pair.open.to === at && node.kind !== 'style'));
    });
    if (!before) return { changes: [], cursor: at };
    const { open, close } = wrapping(before)!;
    if (before.kind === 'heading' || before.kind === 'style' || isFloat(before)) {
      return { changes: [], cursor: close.from };
    }
    const next = at === close.to ? close.from : open.from;
    const emptyItem =
      before.kind === 'list' && at === close.to ? before.items.at(-1)?.marker.to : undefined;
    at = Math.max(skipSpaceBack(text, next), emptyItem ?? 0);
    if (at === emptyItem) return { changes: [], cursor: at };
  }
}

/** Turns a heading or formatted text into normal text. */
function unwrap(node: StyleNode | HeadingNode): TextEdit {
  return {
    changes: [remove(node.from, node.inner.from), remove(node.inner.to, node.to)],
    cursor: node.from,
  };
}

/** Backspace at the start of a list item. */
function removeBullet(text: string, list: ListNode, index: number): TextEdit {
  const { marker } = list.items[index]!;
  if (index > 0) {
    // Continue the item before it.
    const from = skipSpaceBack(text, marker.from);
    const isEmpty = isBlank(text.slice(marker.to, itemEnd(list, index)));
    const insert = isEmpty || from === list.items[index - 1]!.marker.to ? '' : ' ';
    return { changes: [{ from, to: marker.to, insert }], cursor: from + insert.length };
  }
  const second = list.items[1];
  if (!second) {
    const end = skipSpaceBack(text, list.end.from);
    return {
      changes: [remove(list.from, marker.to), remove(Math.max(end, marker.to), list.to)],
      cursor: list.from,
    };
  }
  // The first item becomes text before the list, which starts again at the second item.
  const begin = text.slice(list.begin.from, list.begin.to).trimEnd();
  return {
    changes: [remove(list.from, marker.to), insertAt(second.marker.from, `${begin}\n`)],
    cursor: list.from,
  };
}

/** Where the contents of an item end. */
function itemEnd(list: ListNode, index: number): number {
  return list.items[index + 1]?.marker.from ?? list.end.from;
}

/** Calculates what Enter does: a new paragraph, or a new item in a list. */
function enterEdit(text: string, nodes: readonly LatexNode[], position: number): TextEdit {
  const heading = nodes.find(
    (node): node is HeadingNode =>
      node.kind === 'heading' && node.inner.from <= position && position <= node.inner.to,
  );
  if (heading) {
    if (position === heading.inner.from && heading.inner.from < heading.inner.to) {
      return { changes: [insertAt(heading.from, '\n\n')], cursor: position + 2 };
    }
    const at = snapOutOfStyles(nodes, position, heading.inner);
    const rest = text.slice(at, heading.inner.to);
    const changes = [insertAt(heading.to, `\n\n${rest.trimStart()}`)];
    if (rest) changes.unshift(remove(at, heading.inner.to));
    return { changes, cursor: heading.to - rest.length + 2 };
  }

  // LaTeX does not allow a new paragraph in a caption.
  const caption = captionAt(nodes, position);
  if (caption) return leaveFigure(text, nodes, caption.figure);

  const lists = nodes.filter(
    (node): node is ListNode =>
      node.kind === 'list' && node.begin.to <= position && position <= node.end.from,
  );
  const list = lists.at(-1);
  const index = list?.items.findLastIndex(({ marker }) => marker.to <= position) ?? -1;
  if (list && index >= 0) {
    const { marker } = list.items[index]!;
    const isLast = index === list.items.length - 1;
    if (isLast && isBlank(text.slice(marker.to, list.end.from)))
      return leaveList(text, list, index);
    const indent = /^[ \t]*/.exec(text.slice(marker.from, marker.to))![0];
    return split(text, nodes, position, `\n${indent}\\item `);
  }
  const line = lineAt(text, position);
  return split(text, nodes, position, isBlank(text.slice(line.from, line.to)) ? '\n' : '\n\n');
}

/** Goes to the paragraph after a figure, and starts one if there is none. */
function leaveFigure(text: string, nodes: readonly LatexNode[], { to }: Range): TextEdit {
  const space = /^\s*/.exec(text.slice(to))![0];
  const next = to + space.length;
  const breaks = space.split('\n').length - 1;
  const isText = !nodes.some(
    (node) =>
      node.from === next &&
      (['frame', 'heading', 'list', 'block', 'figure', 'table', 'listing', 'comment'].includes(
        node.kind,
      ) ||
        (node.kind === 'math' && node.display) ||
        (node.kind === 'chip' && node.tone === 'code')),
  );
  if (breaks >= 2 && next < text.length && isText) return { changes: [], cursor: next };
  // An empty line that is there already is used again.
  if (breaks >= 3)
    return { changes: [], cursor: to + space.indexOf('\n', space.indexOf('\n') + 1) + 1 };
  return { changes: [insertAt(to, '\n\n')], cursor: to + 2 };
}

/** Enter in an empty last item ends the list, as in Word. */
function leaveList(text: string, list: ListNode, index: number): TextEdit {
  if (index === 0) return { changes: [remove(list.from, list.to)], cursor: list.from };
  const from = skipSpaceBack(text, list.items[index]!.marker.from);
  const changes = [{ from, to: list.end.from, insert: '\n' }, insertAt(list.to, '\n\n')];
  return { changes, cursor: positionAfter(changes, list.to) };
}

/** Puts a separator at a position and continues the formatting after it. */
function split(
  text: string,
  nodes: readonly LatexNode[],
  position: number,
  separator: string,
): TextEdit {
  const styles = stylesAround(nodes, position);
  let at = position;
  // At the edge of formatted text, simply go outside.
  while (styles.length > 0) {
    const inner = styles.at(-1)!;
    if (at === inner.inner.to) at = inner.to;
    else if (at === inner.inner.from) at = inner.from;
    else break;
    styles.pop();
  }
  const close = '}'.repeat(styles.length);
  const open = styles.map((style) => text.slice(style.from, style.inner.from)).join('');
  let from = at;
  let to = at;
  while (/[ \t]/.test(text[from - 1] ?? '') && !nodes.some((node) => endsAt(node, from))) from--;
  while (/[ \t]/.test(text[to] ?? '')) to++;
  const insert = close + separator + open;
  return { changes: [{ from, to, insert }], cursor: from + insert.length };
}

/** True when hidden code ends at a position, so the space before it belongs to the code. */
function endsAt(node: LatexNode, position: number): boolean {
  if (node.kind === 'list') return node.items.some(({ marker }) => marker.to === position);
  return isAtom(node) && node.to === position;
}

function stylesAround(nodes: readonly LatexNode[], position: number): StyleNode[] {
  return nodes.filter(
    (node): node is StyleNode =>
      node.kind === 'style' && node.inner.from <= position && position <= node.inner.to,
  );
}

/** Moves a position to the end of formatted text that it would cut in two. */
function snapOutOfStyles(nodes: readonly LatexNode[], position: number, limit: Range): number {
  const outer = stylesAround(nodes, position).find((style) => contains(limit, style));
  return outer ? outer.to : position;
}

const ESCAPES = new Map([
  ['\\', '\\textbackslash{}'],
  ['~', '\\textasciitilde{}'],
  ['^', '\\textasciicircum{}'],
  ['“', '``'],
  ['”', "''"],
  ...[...'{}%&#_$'].map((char): [string, string] => [char, `\\${char}`]),
]);

/** Writes text so that LaTeX prints exactly the same characters. */
export function escapeText(text: string): string {
  return text.replace(/[\\~^“”{}%&#_$]/g, (char) => ESCAPES.get(char)!);
}

/**
 * Returns the LaTeX for typed text.
 *
 * @param before The text before the cursor; a few characters are enough.
 */
export function typeText(typed: string, before: string): string {
  // LaTeX has no neutral double quote: it needs to know where a quotation starts.
  const text = typed === '"' ? (/(?:^|[\s([{~-])$/.test(before) ? '``' : "''") : escapeText(typed);
  // Right after a command like \ldots, a letter would become part of its name and a
  // space would disappear.
  return endsWithCommand(before) && /^[a-zA-Z\s]/.test(text) ? `{}${text}` : text;
}

/** Returns pasted text as LaTeX. Text that already is LaTeX stays as it is. */
export function pasteText(pasted: string): string {
  const isPath = /^"?[a-zA-Z]:\\/.test(pasted);
  const isLatex = !isPath && /\\(?:[a-zA-Z]{2,}|[%&_#${}()[\]])/.test(pasted);
  return isLatex ? pasted : escapeText(pasted);
}

/** Switches bold, italic and so on for the selection. */
function toggleStyleEdit(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  style: TextStyle,
): TextEdit | null {
  const command = `\\${COMMAND_OF_STYLE[style]}{`;
  const isStyle = (node: LatexNode): node is StyleNode =>
    node.kind === 'style' && node.style === style;

  if (selection.from === selection.to) {
    const { from } = selection;
    if (isCode(nodes, from)) return null;
    const inside = nodes.find(
      (node): node is StyleNode =>
        isStyle(node) && node.inner.from <= from && from <= node.inner.to,
    );
    // Switching it on starts formatted text here; switching it off at its end leaves it.
    if (!inside) return { changes: [insertAt(from, `${command}}`)], cursor: from + command.length };
    if (inside.inner.from === inside.inner.to) return unwrap(inside);
    if (from === inside.inner.to) return { changes: [], cursor: inside.to };
    return { changes: unwrap(inside).changes };
  }

  // Formatted text that is only partly selected is included completely, because code
  // such as \textbf{ \textit{ } } must stay properly nested.
  const range = { ...selection };
  for (const node of [...nodes, ...nodes]) {
    if (!isAtom(node) && node.kind !== 'style') continue;
    if (isStyle(node) || !overlaps(range, node) || contains(node, range)) continue;
    range.from = Math.min(range.from, node.from);
    range.to = Math.max(range.to, node.to);
  }

  const around = nodes.find(
    (node): node is StyleNode => isStyle(node) && contains(node.inner, range),
  );
  if (around) {
    const { inner } = around;
    return {
      changes: [
        range.from === inner.from ? remove(around.from, inner.from) : insertAt(range.from, '}'),
        range.to === inner.to ? remove(inner.to, around.to) : insertAt(range.to, command),
      ],
    };
  }

  // Commands like \textbf cannot contain paragraphs or list items, so every line gets its
  // own. Parts that are not text are left out.
  const blocked: Range[] = [];
  const old = nodes.filter((node) => isStyle(node) && overlaps(node, range)) as StyleNode[];
  for (const node of nodes) {
    const pair = wrapping(node);
    if (pair && !(node.kind === 'style' && !isStyle(node))) blocked.push(pair.open, pair.close);
    if (node.kind === 'list') blocked.push(...node.items.map(({ marker }) => marker));
    if (node.kind === 'comment' || node.kind === 'frame') blocked.push(node);
    if (node.kind === 'math' && node.display) blocked.push(node);
    if (node.kind === 'chip' && text.slice(node.from, node.to).includes('\n')) blocked.push(node);
    if (isFloat(node) && !node.caption) blocked.push(node);
  }
  for (const match of text.slice(range.from, range.to).matchAll(/\n/g)) {
    blocked.push({ from: range.from + match.index, to: range.from + match.index + 1 });
  }

  const parts: Range[] = [];
  let from = range.from;
  for (const piece of [
    ...blocked.sort((a, b) => a.from - b.from),
    { from: range.to, to: range.to },
  ]) {
    const to = Math.min(piece.from, range.to);
    if (to > from) {
      const part = text.slice(from, to);
      const start = from + part.length - part.trimStart().length;
      if (part.trim()) parts.push({ from: start, to: start + part.trim().length });
    }
    from = Math.max(from, piece.to);
    if (from >= range.to) break;
  }

  const isAllStyled = parts.every((part) => old.some(({ inner }) => contains(inner, part)));
  if (isAllStyled) {
    // Sorted, because the same style can be inside itself.
    const changes = old.flatMap((node) => unwrap(node).changes).sort((a, b) => a.from - b.from);
    return changes.length > 0 ? { changes } : null;
  }
  const changes = parts
    .filter((part) => !old.some(({ inner }) => contains(inner, part)))
    .flatMap((part) => [insertAt(part.from, command), insertAt(part.to, '}')]);
  return changes.length > 0 ? { changes: changes.sort((a, b) => a.from - b.from) } : null;
}

/** Turns the line at the cursor into a heading, or into normal text (null). */
function setHeadingEdit(
  text: string,
  nodes: readonly LatexNode[],
  position: number,
  level: number | null,
): TextEdit | null {
  const heading = nodes.find(
    (node): node is HeadingNode =>
      node.kind === 'heading' && node.from <= position && position <= node.to,
  );
  if (heading) {
    if (level === null) return { changes: unwrap(heading).changes };
    const name = /^\\[a-zA-Z]+/.exec(text.slice(heading.from, heading.to))![0];
    const to = heading.from + name.length;
    return { changes: [{ from: heading.from, to, insert: `\\${COMMAND_OF_LEVEL[level]!}` }] };
  }
  if (level === null || isCode(nodes, position)) return null;

  const line = lineAt(text, position);
  // A heading can only hold text of one line: nothing that starts or ends elsewhere.
  const isPlain = nodes.every((node) => {
    if (!overlaps(node, line)) return true;
    if (node.kind === 'block') return contains({ from: node.begin.to, to: node.end.from }, line);
    if (node.kind === 'math' && node.display) return false;
    return (isAtom(node) || node.kind === 'style') && contains(line, node);
  });
  if (!isPlain) return null;
  const content = text.slice(line.from, line.to);
  const from = line.from + content.length - content.trimStart().length;
  const to = isBlank(content) ? from : line.from + content.trimEnd().length;
  const command = `\\${COMMAND_OF_LEVEL[level]!}{`;
  return {
    changes:
      from === to ? [insertAt(from, `${command}}`)] : [insertAt(from, command), insertAt(to, '}')],
    cursor: Math.min(Math.max(position, from), to) + command.length,
  };
}

/** Turns paragraphs into a list, a list into paragraphs, or changes the kind of list. */
function toggleListEdit(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  name: ListName,
): TextEdit | null {
  const list = nodes.findLast(
    (node): node is ListNode =>
      node.kind === 'list' && node.begin.to <= selection.from && selection.to <= node.end.from,
  );
  if (list && list.name !== name) {
    const rename = (range: Range) => ({
      ...range,
      insert: text.slice(range.from, range.to).replace(`{${list.name}}`, `{${name}}`),
    });
    return { changes: [rename(list.begin), rename(list.end)] };
  }
  if (list) {
    // Blank lines between the items keep them separate paragraphs.
    const changes = list.items.map(({ marker }, index) =>
      index === 0
        ? remove(list.from, marker.to)
        : { from: skipSpaceBack(text, marker.from), to: marker.to, insert: '\n\n' },
    );
    const last = list.items.at(-1);
    if (!last) return null;
    changes.push(remove(Math.max(skipSpaceBack(text, list.end.from), last.marker.to), list.to));
    return { changes };
  }

  const range = { from: lineAt(text, selection.from).from, to: lineAt(text, selection.to).to };
  // An equation over several lines is taken along completely. Doing it twice also covers
  // parts that only touch the range after the first time.
  for (const node of [...nodes, ...nodes]) {
    if (!overlaps(node, range) || contains(node, range)) continue;
    range.from = Math.min(range.from, lineAt(text, node.from).from);
    range.to = Math.max(range.to, lineAt(text, node.to).to);
  }
  const isPlain = !nodes.some(
    (node) =>
      overlaps(node, range) &&
      (['frame', 'heading', 'list', 'comment', 'figure', 'table', 'listing'].includes(node.kind) ||
        (node.kind === 'block' && !contains({ from: node.begin.to, to: node.end.from }, range))),
  );
  if (!isPlain || isCode(nodes, selection.from)) return null;
  const paragraphs = text
    .slice(range.from, range.to)
    .split(/\n[ \t]*\n\s*/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const items = (paragraphs.length > 0 ? paragraphs : ['']).map((item) => `  \\item ${item}`);
  const insert = `\\begin{${name}}\n${items.join('\n')}\n\\end{${name}}`;
  return {
    changes: [{ ...range, insert }],
    cursor: range.from + insert.length - `\n\\end{${name}}`.length,
  };
}

/**
 * Inserts an empty formula. The cursor ends up inside it.
 *
 * @param display True for a centered equation on its own line. A heading or a caption cannot
 *   have one, so it gets a formula in the text instead.
 */
export function insertFormula(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  display: boolean,
): TextEdit | null {
  return besideNotes(text, nodes, selection, (bare, bareNodes, range) =>
    insertFormulaEdit(bare, bareNodes, range, display),
  );
}

function insertFormulaEdit(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  display: boolean,
): TextEdit | null {
  const isInside =
    contextAt(nodes, selection.from).heading !== null || captionAt(nodes, selection.from) !== null;
  if (isCode(nodes, selection.from)) return null;
  if (!display || isInside) {
    // After a full stop or comma, the formula would stick to the text.
    const space = /[.,;:!?]/.test(text.charAt(selection.to - 1)) ? ' ' : '';
    const changes = [insertAt(selection.to, `${space}\\({}\\)`)];
    return tidy(text, nodes, { changes, cursor: selection.to + space.length + 2 });
  }
  const at = stylesAround(nodes, selection.to)[0]?.to ?? selection.to;
  return tidy(text, nodes, displayFormula(text, { from: at, to: at }, '{}'));
}

/** Puts an equation on its own line in place of a range. The cursor ends up inside it. */
function displayFormula(text: string, range: Range, formula: string): TextEdit {
  const before = isBlank(text.slice(lineAt(text, range.from).from, range.from)) ? '' : '\n';
  const after = isBlank(text.slice(range.to, lineAt(text, range.to).to)) ? '' : '\n';
  const open = `${before}\\begin{equation}\n  `;
  return {
    changes: [{ ...range, insert: `${open}${formula}\n\\end{equation}${after}` }],
    cursor: range.from + open.length,
  };
}

/**
 * Moves a formula from the text to its own line, or back. The cursor ends up inside it.
 *
 * @returns Null when that is not possible: LaTeX has no equations on their own line in a
 *   heading, a caption or bold text, and an equation with a label or several lines needs its own line.
 */
export function moveFormula(
  text: string,
  nodes: readonly LatexNode[],
  node: MathNode,
): TextEdit | null {
  const formula = text.slice(node.body.from, node.body.to).trim();
  if (!node.display) {
    const isInside =
      contextAt(nodes, node.from).heading !== null || captionAt(nodes, node.from) !== null;
    if (isInside || stylesAround(nodes, node.from).length > 0) return null;
    return tidy(text, nodes, displayFormula(text, node, formula));
  }
  const isSimple = [null, 'equation', 'equation*', 'displaymath'].includes(node.environment);
  if (!isSimple || /\\(?:label|tag|nonumber|notag|begin)\b|(?<!\\)%|\\\\/.test(formula))
    return null;
  const insert = `\\(${formula.replace(/\s*\n\s*/g, ' ')}\\)`;
  const changes = [{ from: node.from, to: node.to, insert }];
  return tidy(text, nodes, { changes, cursor: node.from + 2 });
}

/**
 * Limits a selection within a figure to its caption.
 *
 * The caption looks like a line of text. Selecting that line also selects the hidden code
 * around it, but typing something else must not delete the picture.
 */
function clipToCaption(text: string, nodes: readonly LatexNode[], range: Range): Range {
  const found = captionAt(nodes, range.from);
  if (!found) return range;
  const { figure, caption } = found;
  const isInside =
    range.to <= figure.to || (range.to === figure.to + 1 && text[figure.to] === '\n');
  if (!isInside) return range;
  const clip = (position: number) => Math.min(Math.max(position, caption.from), caption.to);
  return { from: clip(range.from), to: clip(range.to) };
}

/**
 * Deletes a selection, or replaces it with other text, without breaking hidden code.
 *
 * @param insert LaTeX to put in its place.
 */
export function replaceVisible(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  insertion = '',
): TextEdit {
  const isNear = nodes.some(
    (node) =>
      node.kind === 'comment' &&
      node.isNote &&
      node.from <= selection.to + 1 &&
      selection.from <= node.to + 1,
  );
  // Most typing is far away from a note, and then nothing has to be read again.
  if (!isNear) return replaceVisibleEdit(text, nodes, selection, insertion);
  return besideNotes(text, nodes, selection, (bare, bareNodes, range) =>
    replaceVisibleEdit(bare, bareNodes, range, insertion),
  );
}

function replaceVisibleEdit(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  insertion: string,
): TextEdit {
  const range = clipToCaption(text, nodes, selection);
  // A caption is one paragraph on one line.
  const caption = captionAt(nodes, range.from)?.caption;
  const insert =
    caption && caption.from <= range.from && range.from <= caption.to
      ? insertion.replace(/(?:\\\\)?\s*\n\s*/g, ' ')
      : insertion;
  const changes: TextChange[] = visibleRanges(text, nodes, range).map((part) => ({
    ...part,
    insert: '',
  }));
  if (changes[0]) changes[0].insert = insert;
  else if (insert) changes.push(insertAt(range.from, insert));
  const cursor = (changes[0]?.from ?? range.from) + insert.length;
  return tidy(text, nodes, { changes, cursor });
}

/** Calculates what Backspace does. Returns null when there is nothing to delete. */
export function backspace(
  text: string,
  nodes: readonly LatexNode[],
  position: number,
): TextEdit | null {
  return besideNotes(text, nodes, { from: position, to: position }, (bare, bareNodes, { from }) => {
    const edit = backspaceEdit(bare, bareNodes, from);
    return edit && tidy(bare, bareNodes, edit);
  });
}

/** Calculates what Enter does: a new paragraph, or a new item in a list. */
export function enter(text: string, nodes: readonly LatexNode[], position: number): TextEdit {
  return besideNotes(text, nodes, { from: position, to: position }, (bare, bareNodes, { from }) =>
    tidy(bare, bareNodes, enterEdit(bare, bareNodes, from)),
  );
}

/** Switches bold, italic and so on for the selection. */
export function toggleStyle(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  style: TextStyle,
): TextEdit | null {
  return besideNotes(text, nodes, selection, (bare, bareNodes, range) => {
    const edit = toggleStyleEdit(bare, bareNodes, range, style);
    return edit && tidy(bare, bareNodes, edit);
  });
}

/** Turns the line at the cursor into a heading, or into normal text (null). */
export function setHeading(
  text: string,
  nodes: readonly LatexNode[],
  position: number,
  level: number | null,
): TextEdit | null {
  return besideNotes(text, nodes, { from: position, to: position }, (bare, bareNodes, { from }) => {
    const edit = setHeadingEdit(bare, bareNodes, from, level);
    return edit && tidy(bare, bareNodes, edit);
  });
}

/** Turns paragraphs into a list, a list into paragraphs, or changes the kind of list. */
export function toggleList(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  name: ListName,
): TextEdit | null {
  return besideNotes(text, nodes, selection, (bare, bareNodes, range) => {
    const edit = toggleListEdit(bare, bareNodes, range, name);
    return edit && tidy(bare, bareNodes, edit);
  });
}

/**
 * Returns a selection as complete LaTeX, for the clipboard.
 *
 * A selection that starts in the middle of bold text, for example, does not contain the
 * "\textbf{". Pasting only its "}" somewhere else would break that document. Notes are left out.
 */
export function copyVisible(text: string, nodes: readonly LatexNode[], selection: Range): string {
  const notes = nodes.filter((node) => node.kind === 'comment' && node.isNote);
  if (notes.length > 0) {
    // Notes are for this document. They only move along when the text is cut; see notesOn.
    const bare = withoutLines(text, notes);
    const range = { from: bare.toBare(selection.from), to: bare.toBare(selection.to) };
    return copyVisible(bare.text, scanLatex(bare.text), range);
  }
  const range = clipToCaption(text, nodes, selection);
  let start = '';
  let end = '';
  for (const node of nodes) {
    const pair = wrapping(node);
    if (!pair || !overlaps(node, range) || contains(range, node)) continue;
    const { open, close } = pair;
    const isList = node.kind === 'list';
    const hasOpen = contains(range, open);
    const hasClose = contains(range, close);
    const hasItem = isList && node.items.some(({ marker }) => contains(range, marker));
    if (!hasOpen && !hasClose && !hasItem) continue;
    if (!hasOpen) start += text.slice(open.from, open.to) + (isList ? '\\item ' : '');
    if (!hasClose) end = `${isList ? '\n' : ''}${text.slice(close.from, close.to)}${end}`;
  }
  return start + text.slice(range.from, range.to) + end;
}
