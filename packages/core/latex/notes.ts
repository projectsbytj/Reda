/**
 * Notes on words of the text: where they belong, how they are added, and how they follow an edit.
 *
 * noteFormat.ts says how a note is written. A note has no position in it, only the words that it
 * is about. So the words are searched in the paragraph below the note, and are found again after
 * edits in any other program. If they are not there anymore, the note stays at its paragraph.
 */

import {
  cleanAuthor,
  noteHead,
  readNotes,
  writeNote,
  type NoteContent,
  type WrittenNote,
} from './noteFormat.ts';
import { scanLatex, type LatexNode, type Range } from './scanLatex.ts';
import type { TextChange, TextEdit } from './visualEdits.ts';

/** A part of the text that a comment can stand above: a paragraph, a list item, a figure. */
export interface NoteBlock extends Range {
  /** Start of its first line, where the note goes. */
  line: number;
}

/** A note with its place in the text of now. */
export interface PlacedNote extends WrittenNote {
  /** Stays the same while the note says the same, also when it moves or gets an answer. */
  id: string;
  /** The words that it is about; null if they are not there anymore, or for a whole paragraph. */
  words: Range | null;
  /** What it belongs to; null if there is no text below it. */
  block: NoteBlock | null;
}

/** Longer quotes are shortened in the middle, so that the file stays readable. */
const MAX_QUOTE = 160;
const KEPT_START = 80;
const KEPT_END = 50;
const GAP = ' [...] ';
/** A quote of this length is also looked for in the paragraphs beside the one below the note. */
const CLEAR_QUOTE = 12;
/** How many paragraphs on each side. */
const NEIGHBOURS = 3;

const isBlank = (text: string) => text.trim() === '';

/** True for a part that is drawn or printed as one thing, so that no comment can be inside. */
const isWhole = (node: LatexNode) =>
  node.kind !== 'list' && node.kind !== 'block' && node.kind !== 'comment';

/** Finds the parts of the text that a note can stand above, in the order of the text. */
export function noteBlocks(
  text: string,
  nodes: readonly LatexNode[] = scanLatex(text),
): NoteBlock[] {
  const starts = new Set<number>();
  /** Positions after which the next line starts something new. */
  const ends: number[] = [];
  const whole: Range[] = [];
  const notes: Range[] = [];
  const lineEnd = (position: number) => {
    const end = text.indexOf('\n', position);
    return end === -1 ? text.length : end;
  };
  for (const node of nodes) {
    if (node.kind === 'comment' && node.isNote) notes.push(node);
    if (isWhole(node)) whole.push(node);
    if (node.kind === 'list' || node.kind === 'block') {
      starts.add(node.begin.from).add(node.end.from);
      ends.push(Math.min(node.begin.to, lineEnd(node.begin.from)), node.end.to);
      if (node.kind === 'list') {
        for (const { marker } of node.items) {
          starts.add(marker.from + /^\s*/.exec(text.slice(marker.from, marker.to))![0].length);
        }
      }
    }
    const isLarge =
      ['heading', 'figure', 'table', 'listing', 'frame'].includes(node.kind) ||
      (node.kind === 'math' && node.display) ||
      // A command such as \newpage, or an unknown environment, but not \noindent before a text.
      (node.kind === 'chip' &&
        node.tone === 'code' &&
        isBlank(text.slice(node.to, lineEnd(node.to))));
    if (isLarge) {
      starts.add(node.from);
      ends.push(node.to);
    }
  }
  ends.sort((a, b) => a - b);

  const blocks: NoteBlock[] = [];
  let current: NoteBlock | null = null;
  let nextWhole = 0;
  let nextNote = 0;
  let nextEnd = 0;
  let line = 0;
  while (line < text.length) {
    // The lines of a note are not text, and do not end the paragraph around them either.
    while (nextNote < notes.length && notes[nextNote]!.from < line) nextNote++;
    if (notes[nextNote]?.from === line) {
      line = notes[nextNote]!.to + 1;
      continue;
    }
    // Everything up to the end of the last part that starts here is one long line.
    let end = lineEnd(line);
    while (nextWhole < whole.length && whole[nextWhole]!.from <= end) {
      const { from, to } = whole[nextWhole++]!;
      if (to > end && from <= end) end = lineEnd(to);
    }
    const code = text.slice(line, end);
    if (isBlank(code)) current = null;
    else {
      const from = line + code.length - code.trimStart().length;
      const to = line + code.trimEnd().length;
      if (!current || starts.has(from)) blocks.push((current = { line, from, to }));
      else current.to = to;
      while (nextEnd < ends.length && ends[nextEnd]! < line) nextEnd++;
      for (let index = nextEnd; index < ends.length && ends[index]! <= end; index++) {
        if (isBlank(text.slice(ends[index], end))) current = null;
      }
    }
    line = end + 1;
  }
  // Settings are not text, and nothing can follow the end of the document.
  const frames = nodes.filter(({ kind }) => kind === 'frame');
  return blocks.filter(
    (block) =>
      !frames.some((frame) => frame.from < block.to && block.from < frame.to) &&
      !/^\\end\s*\{/.test(text.slice(block.from, block.from + 10)),
  );
}

/** The text that a reader sees, with the place of every character in the code. */
interface ReadableText {
  text: string;
  /** Where the code of each character starts. */
  from: number[];
  to: number[];
}

/**
 * Reads a part of the text as a person does: without the commands around bold text, with signs in
 * place of their commands, and with single spaces. Formulas and other code stay as they are.
 */
function readable(text: string, nodes: readonly LatexNode[], { from, to }: Range): ReadableText {
  const pieces: (Range & { insert: string })[] = [];
  const add = (start: number, end: number, insert = '') => {
    if (start < end) pieces.push({ from: start, to: end, insert });
  };
  for (const node of nodes) {
    if (node.from >= to) break;
    if (node.to <= from) continue;
    if (node.kind === 'comment') add(node.from, node.to);
    else if (node.kind === 'symbol') add(node.from, node.to, node.text === '↵' ? ' ' : node.text);
    else if (node.kind === 'style' || node.kind === 'heading') {
      add(node.from, node.inner.from);
      add(node.inner.to, node.to);
    } else if (node.kind === 'list' || node.kind === 'block') {
      add(node.begin.from, node.begin.to, ' ');
      add(node.end.from, node.end.to, ' ');
      if (node.kind === 'list')
        for (const { marker } of node.items) add(marker.from, marker.to, ' ');
    }
  }
  pieces.sort((a, b) => a.from - b.from);

  const result: ReadableText = { text: '', from: [], to: [] };
  let chars = '';
  const push = (char: string, start: number, end: number) => {
    for (const unit of char.split('')) {
      const isSpace = /\s/.test(unit);
      // One space is enough, and none is needed at the start.
      if (isSpace && (chars === '' || chars.endsWith(' '))) continue;
      chars += isSpace ? ' ' : unit;
      result.from.push(start);
      result.to.push(end);
    }
  };
  let at = from;
  const copy = (end: number) => {
    for (; at < end; at++) push(text[at]!, at, at + 1);
  };
  for (const piece of pieces) {
    if (piece.from < at) continue;
    if (piece.from >= to) break;
    copy(piece.from);
    push(piece.insert, piece.from, piece.to);
    at = piece.to;
  }
  copy(to);
  result.text = chars;
  return result;
}

/** Shortens a long quote in its middle, between words. */
function shortenQuote(quote: string): string {
  if (quote.length <= MAX_QUOTE) return quote;
  const start = quote.slice(0, KEPT_START).replace(/\s+\S*$/, '');
  const end = quote.slice(-KEPT_END).replace(/^\S*\s+/, '');
  return start + GAP + end;
}

/** Lists the places of a quote in a text that a reader sees, as ranges in the code. */
function findQuote({ text, from, to }: ReadableText, quote: string): Range[] {
  if (quote === '') return [];
  const found: Range[] = [];
  const add = (start: number, end: number) => found.push({ from: from[start]!, to: to[end - 1]! });
  for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) {
    add(at, at + quote.length);
  }
  const gap = quote.indexOf(GAP);
  if (found.length > 0 || gap <= 0) return found;
  const start = quote.slice(0, gap);
  const end = quote.slice(gap + GAP.length);
  if (end === '') return found;
  for (let at = text.indexOf(start); at !== -1; at = text.indexOf(start, at + 1)) {
    const last = text.indexOf(end, at + start.length);
    if (last !== -1) add(at, last + end.length);
  }
  return found;
}

/** Finds the words of a note in its block, or in one beside it. */
function findWords(
  text: string,
  nodes: readonly LatexNode[],
  blocks: readonly NoteBlock[],
  block: NoteBlock | null,
  { quote, place, to }: Pick<WrittenNote, 'quote' | 'place' | 'to'>,
): { words: Range; block: NoteBlock } | null {
  if (quote === null) return null;
  const own = block ? findQuote(readable(text, nodes, block), quote) : [];
  if (block && own.length > 0) return { words: own[Math.min(place, own.length) - 1]!, block };
  // Someone can have written a paragraph between the note and its words. Only if there is no
  // doubt: a short word is everywhere.
  if (quote.length < CLEAR_QUOTE || !quote.includes(' ')) return null;
  const next = blocks.findIndex(({ line }) => line > to);
  const middle = next === -1 ? blocks.length : next;
  const others = blocks
    .slice(Math.max(0, middle - NEIGHBOURS - 1), middle + NEIGHBOURS)
    .filter((other) => other !== block)
    .flatMap((other) =>
      findQuote(readable(text, nodes, other), quote).map((words) => ({ words, block: other })),
    );
  return others.length === 1 ? others[0]! : null;
}

/** A short fingerprint of a note (FNV-1a). */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** The block that contains a position, or starts in the line there. */
const blockAt = (blocks: readonly NoteBlock[], position: number) =>
  blocks.find((block) => block.line <= position && position <= block.to) ?? null;

/** Finds all notes of a text with the words that they are about. */
export function findNotes(
  text: string,
  nodes: readonly LatexNode[] = scanLatex(text),
): PlacedNote[] {
  const notes = readNotes(text);
  if (notes.length === 0) return [];
  const blocks = noteBlocks(text, nodes);
  const counts = new Map<string, number>();
  return notes.map((note) => {
    const block = blockBelow(blocks, notes, note.to + 1) ?? blockAt(blocks, note.from);
    const found = findWords(text, nodes, blocks, block, note);
    const key = fingerprint(`${note.author}\n${note.quote ?? ''}\n${note.text}`);
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return {
      ...note,
      id: count === 1 ? key : `${key}-${count}`,
      words: found?.words ?? null,
      block: found?.block ?? block,
    };
  });
}

/** What to look at for a note: its words, or the start of what it belongs to. */
export function placeOfNote(note: PlacedNote): Range {
  const from = note.block?.from ?? note.from;
  return note.words ?? { from, to: from };
}

/** Lists the words that belong to a quote, and which of them is meant. */
function quoteOf(
  text: string,
  nodes: readonly LatexNode[],
  block: NoteBlock,
  range: Range,
): { quote: string; place: number } | null {
  const selected = readable(text, nodes, range);
  const quote = shortenQuote(selected.text.trim());
  if (quote === '') return null;
  const places = findQuote(readable(text, nodes, block), quote);
  // The first place that touches the selection.
  const index = places.findIndex(({ to }) => to > range.from);
  return { quote, place: Math.max(index, 0) + 1 };
}

/**
 * Adds a note on the selected words, or on the whole paragraph without a selection.
 *
 * @returns The edit, and where the new note starts. Null if there is no text here, or if a comment
 *   cannot stand above it, as for the settings of the document.
 */
export function addNote(
  text: string,
  selection: Range,
  author: string,
  nodes: readonly LatexNode[] = scanLatex(text),
): { edit: TextEdit; at: number } | null {
  let { from } = selection;
  let { to } = selection;
  while (from < to && /\s/.test(text[from]!)) from++;
  while (to > from && /\s/.test(text[to - 1]!)) to--;
  const block = blockAt(noteBlocks(text, nodes), from);
  if (!block) return null;
  // A note belongs to one paragraph, so the rest of a longer selection does not count.
  const range = { from: Math.max(from, block.from), to: Math.min(to, block.to) };
  const words = range.from < range.to ? quoteOf(text, nodes, block, range) : null;
  const note = writeNote({ author, quote: null, place: 1, ...words, text: '', answers: [] });
  const at = block.line;
  return { edit: { changes: [{ from: at, to: at, insert: note }] }, at };
}

/** Changes what a note says. Only the characters that differ are replaced. */
export function changeNote(
  text: string,
  note: WrittenNote,
  change: Partial<Pick<NoteContent, 'text' | 'answers'>>,
): TextEdit | null {
  const old = text.slice(note.from, note.to);
  const written = writeNote({ ...note, ...change }).slice(0, -1);
  if (written === old) return null;
  let start = 0;
  while (start < old.length && old[start] === written[start]) start++;
  let end = 0;
  while (
    end < Math.min(old.length, written.length) - start &&
    old.at(-1 - end) === written.at(-1 - end)
  )
    end++;
  const from = note.from + start;
  return {
    changes: [{ from, to: note.to - end, insert: written.slice(start, written.length - end) }],
  };
}

/** Adds an answer below a note. */
export const answerNote = (text: string, note: WrittenNote, author: string, answer: string) =>
  changeNote(text, note, {
    answers: [...note.answers, { author: cleanAuthor(author), text: answer }],
  });

/** Removes a note with its lines, because it is done. */
export const removeNote = (text: string, note: Range): TextEdit => ({
  changes: [{ from: note.from, to: Math.min(note.to + 1, text.length), insert: '' }],
});

/**
 * Takes the notes out of a copied text, for a place that puts them back with {@link keepNotes}.
 *
 * @returns The text without them, and the lines of each note.
 */
export function splitNotes(text: string): { text: string; notes: string[] } {
  const notes = readNotes(text);
  let rest = '';
  let at = 0;
  for (const { from, to } of notes) {
    rest += text.slice(at, from);
    at = Math.min(to + 1, text.length);
  }
  return { text: rest + text.slice(at), notes: notes.map(writeNote) };
}

/** The notes whose words or whole paragraph are in a selection, to move them with the text. */
export function notesOn(
  text: string,
  selection: Range,
  notes: readonly PlacedNote[] = findNotes(text),
): string {
  return notes
    .filter((note) => {
      const place = note.words ?? note.block;
      return place && selection.from <= place.from && place.to <= selection.to;
    })
    .map(writeNote)
    .join('');
}

/** Turns a position before some changes into one after them. */
function movePosition(changes: readonly TextChange[], position: number, side: -1 | 1): number {
  let shift = 0;
  for (const { from, to, insert } of changes) {
    if (to < position || (to === position && (side === 1 || from < to)))
      shift += insert.length - (to - from);
    else if (from < position || (from === position && side === 1 && from === to)) {
      return from + shift + (side === 1 ? insert.length : 0);
    } else break;
  }
  return position + shift;
}

/** The parts of a range that some changes leave as they are, at their old places. */
function untouched(changes: readonly TextChange[], { from, to }: Range): Range[] {
  const parts: Range[] = [];
  let at = from;
  for (const change of changes) {
    if (change.to <= from) continue;
    if (change.from >= to) break;
    if (change.from > at) parts.push({ from: at, to: change.from });
    at = Math.max(at, change.to);
  }
  if (at < to) parts.push({ from: at, to });
  return parts;
}

const applyChanges = (text: string, changes: readonly TextChange[]) => {
  let result = '';
  let at = 0;
  for (const { from, to, insert } of changes) {
    result += text.slice(at, from) + insert;
    at = to;
  }
  return result + text.slice(at);
};

/** What has to happen to the notes after an edit of the text. */
export interface NoteRepair {
  /** Changes to the text after the edit, sorted. */
  changes: TextChange[];
  /** How many notes went away together with their text. */
  removed: number;
}

/**
 * Keeps the notes with their words after an edit in the visual view, which hides the comments.
 *
 * - A note always has lines of its own, directly above the paragraph with its words.
 * - It goes away if its paragraph is deleted. The caller says so, and undo brings both back. If
 *   other text takes the place of the paragraph, the note stays.
 * - If the same words are added or removed before the ones that are meant, their number changes.
 *
 * @param text The text before the edit.
 * @param changes The edit, sorted.
 * @param pasted Notes that belong to the inserted text; see splitNotes.
 */
export function keepNotes(
  text: string,
  changes: readonly TextChange[],
  pasted: readonly string[] = [],
  notes: readonly PlacedNote[] = findNotes(text),
): NoteRepair {
  if (notes.length === 0 && pasted.length === 0) return { changes: [], removed: 0 };
  const edited = applyChanges(text, changes);
  /** The new text of the edit, as ranges in the text after it. */
  const inserted: Range[] = [];
  let shift = 0;
  for (const { from, to, insert } of changes) {
    if (!isBlank(insert)) inserted.push({ from: from + shift, to: from + shift + insert.length });
    shift += insert.length - (to - from);
  }

  // First, notes that lost their own lines are taken out, so that the paragraphs can be read.
  const broken: TextChange[] = [];
  const states = notes.map((note) => {
    const lines = text.slice(note.from, note.to + 1);
    const from = movePosition(changes, note.from, 1);
    // Behind another note that is taken out, the line starts where that one does.
    const last = broken.at(-1);
    const lineStart = last?.to === from ? last.from : from;
    const isWhole =
      untouched(changes, { from: note.from, to: note.to + 1 }).length === 1 &&
      edited.startsWith(lines, from) &&
      (lineStart === 0 || edited[lineStart - 1] === '\n');
    if (!isWhole) {
      const to = movePosition(changes, Math.min(note.to + 1, text.length), -1);
      if (last && last.to === from) last.to = to;
      else if (to > from) broken.push({ from, to, insert: '' });
    }
    return { note, lines, from, isWhole };
  });
  const clean = applyChanges(edited, broken);
  const toClean = (position: number) => movePosition(broken, position, 1);
  /** Back to the text after the edit. The place is the start of a line. */
  const toEdited = (position: number) => {
    let result = position;
    for (const { from, to } of broken) if (from < result) result += to - from;
    return result;
  };
  const nodes = scanLatex(clean);
  const blocks = noteBlocks(clean, nodes);
  const linesOfNotes = readNotes(clean);

  /** Finds the words of a note in the new text of an edit. */
  const findInserted = (quote: string | null, place: number, ranges: readonly Range[]) => {
    if (quote === null) return null;
    for (const block of blocks) {
      const isNew = ranges.some(
        (range) => toClean(range.from) <= block.to && block.from <= toClean(range.to),
      );
      if (!isNew) continue;
      const found = findQuote(readable(clean, nodes, block), quote);
      if (found.length > 0) return found[Math.min(place, found.length) - 1]!.from;
    }
    return null;
  };

  const repairs: TextChange[] = [...broken];
  let removed = 0;
  const insertAbove = (block: NoteBlock, lines: string) => {
    const at = toEdited(block.line);
    repairs.push({ from: at, to: at, insert: lines });
  };

  for (const { note, lines, from, isWhole } of states) {
    const { words, block, quote, place } = note;
    const drop = () => {
      removed++;
      if (isWhole) repairs.push({ from, to: from + lines.length, insert: '' });
    };
    if (!block) {
      // Nothing is below it. Without its empty line, it would belong to another paragraph.
      if (!isWhole || blockAt(blocks, toClean(from + lines.length)) !== null) {
        const isTyped = inserted.length > 0 && isWhole;
        if (!isTyped) drop();
      }
      continue;
    }

    const areWordsLeft =
      words !== null && !changes.some((change) => change.from < words.to && words.from < change.to);
    let target: number | null = null;
    if (areWordsLeft) target = toClean(movePosition(changes, words.from, 1));
    else {
      const start = movePosition(changes, block.from, -1);
      const end = movePosition(changes, block.to, 1);
      const isNew = inserted.some((range) => range.from <= end && start <= range.to);
      const left = untouched(changes, block).find(
        (part) => !isBlank(text.slice(part.from, part.to)),
      );
      // Its paragraph became a list, for example, or was dragged to another place.
      target = findInserted(quote, place, [{ from: start, to: end }, ...inserted]);
      if (target === null && left) {
        const first = left.from + /^\s*/.exec(text.slice(left.from, left.to))![0].length;
        target = toClean(movePosition(changes, first, 1));
      }
      if (target === null && isNew) target = toClean(start);
      if (target === null) {
        // The last letter was deleted, and the empty line is still there: the user goes on typing.
        const isTyping = isWhole && text.slice(block.from, block.to).length <= 2;
        if (!isTyping) drop();
        continue;
      }
    }

    const home =
      blockAt(blocks, target) ?? blocks.findLast(({ line }) => line <= target) ?? blocks[0];
    if (!home) {
      if (!isWhole) drop();
      continue;
    }
    let written = lines;
    if (areWordsLeft && quote !== null) {
      const places = findQuote(readable(clean, nodes, home), quote);
      const index = places.findIndex((range) => range.from === target);
      if (index >= 0 && index + 1 !== place) {
        const old = lines.split('\n', 1)[0]!;
        written = noteHead({ ...note, place: index + 1 }) + lines.slice(old.length);
      }
    }
    // The block that is below the note now, after other notes that are there.
    const now = isWhole ? blockBelow(blocks, linesOfNotes, toClean(from) + lines.length) : null;
    if (isWhole && now === home) {
      if (written !== lines) {
        const headLength = lines.indexOf('\n');
        repairs.push({ from, to: from + headLength, insert: written.split('\n', 1)[0]! });
      }
      continue;
    }
    if (isWhole) repairs.push({ from, to: from + lines.length, insert: '' });
    insertAbove(home, written);
  }

  for (const lines of pasted) {
    const [note] = readNotes(lines);
    const target = findInserted(note?.quote ?? null, note?.place ?? 1, inserted);
    const home =
      blockAt(blocks, target ?? toClean(inserted[0]?.from ?? 0)) ??
      blocks.find((block) => inserted.some((range) => toClean(range.from) <= block.to));
    if (home) insertAbove(home, lines);
    else removed++;
  }
  return { changes: joinChanges(repairs), removed };
}

/** The block that a note with its end at a position is above. */
function blockBelow(
  blocks: readonly NoteBlock[],
  notes: readonly Range[],
  position: number,
): NoteBlock | null {
  let next = position;
  // Several notes can be above one paragraph.
  for (const other of notes) if (other.from === next) next = other.to + 1;
  return blockAt(blocks, next);
}

/** Sorts changes, and joins those at the same place. */
function joinChanges(changes: readonly TextChange[]): TextChange[] {
  const result: TextChange[] = [];
  for (const change of changes.toSorted((a, b) => a.from - b.from || a.to - b.to)) {
    const last = result.at(-1);
    if (last && change.from <= last.to) {
      last.to = Math.max(last.to, change.to);
      last.insert += change.insert;
    } else result.push({ ...change });
  }
  return result;
}
