/**
 * Images side by side: one figure with the parts (a), (b) and so on.
 *
 * LaTeX does this with the environment `subfigure` of the package subcaption. Every function
 * here calculates the new code of the figure and returns only what is different from the old
 * one, so that the user's own formatting stays and undo is one step.
 */

import { compareWords } from '../history/compareTexts.ts';
import { limitCode, PAGE_LIMIT_SHARE, setFigureImage, setFigureWidth } from './figure.ts';
import { fitsInRow, partRows, readGap } from './figureRows.ts';
import { loadPackage } from './insertFloat.ts';
import type { FigureNode, FigurePart, LatexNode } from './scanLatex.ts';
import type { TextChange, TextEdit } from './visualEdits.ts';

/** An image that was saved in the project. */
export interface SavedImage {
  /** Its path from the folder of the main document, with "/". */
  path: string;
  /** See isTallImage. */
  isTall: boolean;
}

/** The parts of the text width that a part of a figure can have, in percent. */
export const PART_PERCENT = { min: 5, max: 100 } as const;

const BESIDE = '\\hfill';
/** Below the others, with some space above the image. */
const BELOW = '\\par\\medskip';
/** Packages that define the same things as subcaption, so that LaTeX refuses both together. */
const CONFLICTS = ['subfig', 'subfigure'];

/** The code between two parts. */
interface Gap {
  code: string;
  /** True where the next part went to a new row by itself, because it did not fit. */
  isWrapped: boolean;
}

/** The code of a figure in pieces. There is one gap less than there are parts. */
interface Pieces {
  before: string;
  parts: string[];
  gaps: Gap[];
  after: string;
}

/** The width that Reda gives every part: two or three fit in a row, and four make two rows. */
function usualShare(count: number): number {
  if (count === 1) return 0.8;
  return count === 2 || count === 4 ? 0.48 : 0.31;
}

/** The height for tall images, as a part of the page. All rows and the captions must fit. */
const heightLimit = (rows: number) => (rows === 1 ? PAGE_LIMIT_SHARE : Math.floor(72 / rows) / 100);

const WIDTH = /^(\\begin\{subfigure\}(?:\[[tbc]\])?\{\s*)([\d.]*)/;

const shareOf = (part: string) => Number(WIDTH.exec(part)![2] || 1);
const withShare = (part: string, share: number) =>
  part.replace(WIDTH, (_, start: string) => start + (share === 1 ? '' : String(share)));

/** Changes a limit for the height that Reda has written. Any other height stays. */
function withHeightLimit(part: string, rows: number): string {
  const isOurs = (share: string) =>
    Array.from({ length: 26 }, (_, index) => heightLimit(index + 1)).includes(Number(share));
  return part.replace(
    /(\\includegraphics\[[^\]]*?\bheight=)([\d.]+)(\\textheight,\s*keepaspectratio)/,
    (all, start: string, share: string, end: string) =>
      isOurs(share) ? start + heightLimit(rows) + end : all,
  );
}

function apply(text: string, changes: readonly TextChange[]): string {
  let result = text;
  for (const { from, to, insert } of [...changes].sort((a, b) => b.from - a.from)) {
    result = result.slice(0, from) + insert + result.slice(to);
  }
  return result;
}

/** The spaces at the start of the line of a position. */
function indentAt(text: string, position: number): string {
  const start = text.lastIndexOf('\n', position - 1) + 1;
  return /^[ \t]*/.exec(text.slice(start, position))![0];
}

function piecesOf(text: string, figure: FigureNode): Pieces {
  const { parts } = figure;
  const rowOf = partRows(text, figure).flatMap((row, index) => row.parts.map(() => index));
  return {
    before: text.slice(figure.from, parts[0]!.from),
    parts: parts.map(({ from, to }) => text.slice(from, to)),
    gaps: parts.slice(1).map(({ from }, index) => {
      const code = text.slice(parts[index]!.to, from);
      return { code, isWrapped: !readGap(code)!.isBreak && rowOf[index] !== rowOf[index + 1] };
    }),
    after: text.slice(parts.at(-1)!.to, figure.to),
  };
}

/** Puts a part in a new row when it does not fit, and back beside the others when it does. */
function arrange(pieces: Pieces): Pieces {
  let used = shareOf(pieces.parts[0]!);
  let rows = 1;
  const gaps = pieces.gaps.map((gap, index): Gap => {
    const share = shareOf(pieces.parts[index + 1]!);
    const code = gap.code.trim();
    const isOurs = code === BESIDE || code.replace(/\s/g, '') === BELOW;
    // The gap of a figure that is drawn can always be read.
    const read = readGap(isOurs ? BESIDE : gap.code)!;
    const { isBreak } = read;
    const fits = !isBreak && fitsInRow(used, read, share);
    used = fits ? used + read.width + share : share;
    if (!fits) rows++;
    if (isBreak || (gap.isWrapped && !fits) || (!isOurs && fits)) return gap;
    const wanted = fits ? BESIDE : BELOW;
    if (code === wanted) return gap;
    if (code === '') return { ...gap, code: `${wanted}${gap.code}` };
    return { ...gap, code: gap.code.replace(code, () => wanted) };
  });
  const parts = pieces.parts.map((part) => withHeightLimit(part, rows));
  return { ...pieces, parts, gaps };
}

/** Puts the pieces together and returns what is different from the code of now. */
function finish(text: string, figure: FigureNode, { before, parts, gaps, after }: Pieces) {
  const code = parts.map((part, index) => part + (gaps[index]?.code ?? '')).join('');
  return editTo(text, figure, before + code + after);
}

/** The edit that gives a figure new code. Null if nothing is different. */
function editTo(text: string, { from, to }: FigureNode, code: string): TextEdit | null {
  const changes: TextChange[] = [];
  let at = from;
  for (const { kind, text: piece } of compareWords(text.slice(from, to), code)) {
    const last = changes.at(-1);
    if (kind === 'same') at += piece.length;
    else if (kind === 'removed') {
      changes.push({ from: at, to: at + piece.length, insert: '' });
      at += piece.length;
    } else if (last?.to === at) last.insert += piece;
    else changes.push({ from: at, to: at, insert: piece });
  }
  return changes.length > 0 ? { changes } : null;
}

/** Turns the image of a normal figure into its first part. */
function piecesOfImage(text: string, figure: FigureNode): Pieces {
  const { image, from, to } = figure;
  const fullWidth = setFigureWidth(text, figure, 100)?.changes ?? [];
  const code = apply(
    text.slice(image.from, image.to),
    fullWidth.map((change) => ({
      ...change,
      from: change.from - image.from,
      to: change.to - image.from,
    })),
  );
  return {
    before: text.slice(from, image.from),
    parts: [partCode(code, indentAt(text, image.from), usualShare(1))],
    gaps: [],
    after: text.slice(image.to, to),
  };
}

/** Writes a part with an empty caption, which already prints its letter. */
function partCode(
  image: string,
  indent: string,
  share: number,
  // The images stand on one line, and the captions start at the same height below them.
  begin = '\\begin{subfigure}[t]',
  unit = '\\linewidth',
): string {
  return [
    `${begin}{${share}${unit}}`,
    `${indent}  \\centering`,
    `${indent}  ${image}`,
    `${indent}  \\caption{}`,
    `${indent}\\end{subfigure}`,
  ].join('\n');
}

/** The width of one more part beside another one, if the user has chosen widths already. */
function shareBeside(text: string, figure: FigureNode, index: number): number {
  const row = partRows(text, figure).find(({ parts }) => parts.includes(index))!;
  const used = row.parts.reduce((sum, part) => sum + figure.parts[part]!.share, 0);
  const room = Math.floor((0.98 - used) * 100 + 1e-6) / 100;
  // Without enough room it goes to a row of its own, as large as its neighbour.
  return room >= 0.2 ? Math.min(room, usualShare(2)) : figure.parts[index]!.share;
}

/**
 * Adds images beside another one of a figure. A normal figure gets the parts (a) and (b), and
 * its caption and label stay for the whole figure.
 *
 * @param index The part beside which they go; 0 for a normal figure.
 * @param side On which side of it.
 */
export function addImages(
  text: string,
  nodes: readonly LatexNode[],
  figure: FigureNode,
  index: number,
  side: 'left' | 'right',
  images: readonly SavedImage[],
): TextEdit | null {
  if (images.length === 0) return null;
  const old = figure.parts[Math.min(index, figure.parts.length - 1)];
  const pieces = old ? piecesOf(text, figure) : piecesOfImage(text, figure);
  const count = pieces.parts.length;
  const isUsual = pieces.parts.every((part) => shareOf(part) === usualShare(count));
  const share = isUsual || !old ? usualShare(count) : shareBeside(text, figure, index);
  const begin = old && text.slice(old.from, old.width.from - 1);
  const unit = old && /\\[a-z]+/.exec(text.slice(old.width.from, old.width.to))![0];
  const indent = indentAt(text, old?.from ?? figure.image.from);
  const added = images.map(({ path, isTall }) => {
    const limit = isTall ? limitCode([]) : '';
    const image = `\\includegraphics[width=\\linewidth${limit}]{${path}}`;
    return partCode(image, indent, share, begin, unit);
  });
  const at = side === 'left' ? index : index + 1;
  pieces.parts.splice(at, 0, ...added);
  const newGap = { code: `${BESIDE}\n${indent}`, isWrapped: false };
  pieces.gaps.splice(index, 0, ...added.map(() => ({ ...newGap })));
  if (isUsual) {
    const usual = usualShare(pieces.parts.length);
    pieces.parts = pieces.parts.map((part) => withShare(part, usual));
  }
  const edit = finish(text, figure, arrange(pieces));
  // The settings of an included file are in another file.
  const start = nodes.find((node) => node.kind === 'frame' && node.part === 'start');
  const load = start && loadPackage(text.slice(0, start.to), 'subcaption');
  return edit && { changes: [...(load ? [load] : []), ...edit.changes] };
}

/** Returns a package of the document that does not work with images side by side, or null. */
export const conflictingPackage = (packages: ReadonlySet<string>): string | null =>
  CONFLICTS.find((name) => packages.has(name)) ?? null;

/** Sets the width of a part, in percent of the text width. Null if it has that width. */
export function setPartWidth(
  text: string,
  figure: FigureNode,
  index: number,
  percent: number,
): TextEdit | null {
  const pieces = piecesOf(text, figure);
  if (!pieces.parts[index] || figure.parts[index]!.share === percent / 100) return null;
  pieces.parts[index] = withShare(pieces.parts[index], percent / 100);
  return finish(text, figure, arrange(pieces));
}

/** Changes the places of a part and its neighbour. The label of each part goes with it. */
export function movePart(
  text: string,
  figure: FigureNode,
  index: number,
  direction: 'left' | 'right',
): TextEdit | null {
  const other = index + (direction === 'left' ? -1 : 1);
  const pieces = piecesOf(text, figure);
  const [part, neighbour] = [pieces.parts[index], pieces.parts[other]];
  if (part === undefined || neighbour === undefined) return null;
  pieces.parts[index] = neighbour;
  pieces.parts[other] = part;
  return finish(text, figure, arrange(pieces));
}

/** Shows another image in a part. Its caption, width and label stay. */
export function setPartImage(
  text: string,
  figure: FigureNode,
  index: number,
  { path, isTall }: SavedImage,
): TextEdit | null {
  const part = figure.parts[index];
  return part
    ? setFigureImage(part, path, isTall, heightLimit(partRows(text, figure).length))
    : null;
}

/**
 * Removes a part. The image file stays. If only one is left, the figure becomes a normal one
 * again, which keeps the caption and the label of that part.
 */
export function removePart(text: string, figure: FigureNode, index: number): TextEdit | null {
  const count = figure.parts.length;
  if (!figure.parts[index] || count < 2) return null;
  if (count === 2) return editTo(text, figure, withoutParts(text, figure, 1 - index));
  const pieces = piecesOf(text, figure);
  const isUsual = pieces.parts.every((part) => shareOf(part) === usualShare(count));
  pieces.parts.splice(index, 1);
  // The space before a part belongs to it. The first one has none.
  pieces.gaps.splice(Math.max(index - 1, 0), 1);
  if (isUsual) pieces.parts = pieces.parts.map((part) => withShare(part, usualShare(count - 1)));
  return finish(text, figure, arrange(pieces));
}

/** The code of a figure as a normal one, with the image of one of its parts. */
function withoutParts(text: string, figure: FigureNode, index: number): string {
  const part = figure.parts[index]!;
  const { image, caption } = part;
  const percent = widthAlone(figure, part);
  const change = percent === null ? null : setFigureWidth(text, part, percent);
  const imageCode = withHeightLimit(
    apply(
      text.slice(image.from, image.to),
      (change?.changes ?? []).map((edit) => ({
        ...edit,
        from: edit.from - image.from,
        to: edit.to - image.from,
      })),
    ),
    1,
  );
  const before = caption ? text.slice(part.from, caption.from) : '';
  const after = text.slice(caption?.to ?? part.from, part.to);
  const labels = (before + after).match(/\\label\s*\{[^{}]*\}/g)?.join('') ?? '';
  const words = caption ? text.slice(caption.from, caption.to).trim() : '';

  const last = figure.parts.at(-1)!;
  const parts = { from: figure.parts[0]!.from, to: last.to };
  if (!figure.caption) {
    const indent = indentAt(text, parts.from);
    const ownCaption = caption ? `\n${indent}\\caption{${words}}` : '';
    const ownLabels = labels && `${ownCaption ? '' : `\n${indent}`}${labels}`;
    const insert = imageCode + ownCaption + ownLabels;
    return moved(text, figure, [{ ...parts, insert }]);
  }
  const shared = text.slice(figure.caption.from, figure.caption.to).trim();
  // Nothing that the user has written gets lost.
  const space = shared && words ? (/[.!?:;,]$/.test(shared) ? ' ' : '. ') : '';
  const captionEnd = text.indexOf('}', figure.caption.to) + 1;
  return moved(text, figure, [
    { ...parts, insert: imageCode },
    { from: figure.caption.to, to: figure.caption.to, insert: space + words },
    // A label only works after the caption.
    { from: captionEnd, to: captionEnd, insert: labels },
  ]);
}

/** Applies changes with positions in the whole text to the code of a figure. */
const moved = (text: string, { from, to }: FigureNode, changes: readonly TextChange[]) =>
  apply(
    text.slice(from, to),
    changes.map((change) => ({ ...change, from: change.from - from, to: change.to - from })),
  );

/** The width of an image without its part, in percent; null if it does not depend on it. */
function widthAlone({ parts }: FigureNode, { share, image }: FigurePart): number | null {
  const width = image.options.find(({ key }) => key === 'width')?.value ?? '';
  const [, number] =
    /^(\d+\.?\d*|\.\d+|)\s*\\(?:linewidth|textwidth|columnwidth)$/.exec(width) ?? [];
  if (number === undefined) return null;
  const isUsual = parts.every((part) => part.share === usualShare(parts.length));
  if (isUsual) return usualShare(1) * 100;
  return Math.max(Math.round(share * Number(number || 1) * 100), 1);
}

/** Writes the caption of a part. Null if it stays the same. */
export function setPartCaption(
  text: string,
  { parts }: FigureNode,
  index: number,
  code: string,
): TextEdit | null {
  const caption = parts[index]?.caption;
  if (!caption || text.slice(caption.from, caption.to) === code) return null;
  return { changes: [{ ...caption, insert: code }] };
}
