/**
 * Finds out which parts of a figure LaTeX puts beside each other.
 *
 * For LaTeX, the parts (a), (b) and so on are like the words of a paragraph: they stand in one
 * row until the next one does not fit. Reda has to know the rows, because the visual view shows
 * the parts where they are in the PDF.
 */

import type { FigureNode, FigurePart } from './scanLatex.ts';

/** The space between two parts. */
export interface PartGap {
  /** Its width as a part of the text width. */
  width: number;
  /** True for \hfill, which takes all the space that is left. */
  isSpread: boolean;
}

export interface FigureRow {
  /** The indexes of the parts in this row. */
  parts: number[];
  /** The space after each part but the last. */
  gaps: PartGap[];
  /** Whether there is extra space above the row. */
  hasSpaceAbove: boolean;
}

/** The text width of a normal article in points, to compare it with a space or a length. */
const TEXT_WIDTH = 345;
const UNITS: Readonly<Record<string, number>> = {
  pt: 1,
  bp: 72.27 / 72,
  in: 72.27,
  cm: 72.27 / 2.54,
  mm: 72.27 / 25.4,
  em: 10,
  ex: 4.3,
};
/** The space between two words, and how much narrower LaTeX can make it. */
const SPACE = 3.33;
const SHRINK = 1.11;

const LENGTH = String.raw`\{\s*(?:\d+\.?\d*|\.\d+)\s*(?:pt|bp|in|cm|mm|em|ex|\\(?:line|text|column)width)\s*\}`;
const TOKEN = [
  String.raw`\s+`,
  // Nothing in it, so it only keeps LaTeX from reading the line break as a space.
  String.raw`%[ \t]*\n[ \t]*`,
  '~',
  String.raw`\\(?:hfill|quad|qquad|par|smallskip|medskip|bigskip)(?![a-zA-Z@])`,
  String.raw`\\\\(?:\[\s*[\d.]+\s*(?:pt|bp|in|cm|mm|em|ex)\s*\])?`,
  String.raw`\\[hv]space${LENGTH}`,
].join('|');

/** Everything that may be between two parts. Use it with lastIndex; it always matches. */
export const PART_GAP = new RegExp(`(?:${TOKEN})*`, 'y');

/** What the code between two parts does. */
export interface Gap extends PartGap {
  /** Whether the next part is in a new row in any case. */
  isBreak: boolean;
  hasSpaceAbove: boolean;
  /** The part of the width that LaTeX can take away. */
  shrink: number;
  /** False if the space would also be at the start of a new row. */
  canWrap: boolean;
}

/** Reads the code between two parts. Null if Reda cannot tell what the PDF shows. */
export function readGap(code: string): Gap | null {
  let points = 0;
  let shrink = 0;
  let before = '}';
  const gap = { isBreak: false, hasSpaceAbove: false, isSpread: false, canWrap: true };
  for (const [token] of code.matchAll(new RegExp(TOKEN, 'g'))) {
    const last = before;
    before = token;
    if (token.startsWith('%')) continue;
    if (/^\s/.test(token)) {
      // After a comment, the first line break is gone already.
      const isParagraph =
        /\n[ \t]*\n/.test(token) || (last.startsWith('%') && token.includes('\n'));
      if (isParagraph) gap.isBreak = true;
      // LaTeX skips spaces after the name of a command, and at the start of a line.
      else if (!gap.isBreak && !/^\\[a-z]+$/.test(last) && !last.startsWith('%')) {
        points += SPACE;
        shrink += SHRINK;
      }
    } else if (/^\\(?:\\|par)/.test(token)) {
      gap.isBreak = true;
      if (token.includes('[')) gap.hasSpaceAbove = true;
    } else if (/^\\(?:vspace|(?:small|med|big)skip)/.test(token)) gap.hasSpaceAbove = true;
    // Space at the start of a row would move the part.
    else if (gap.isBreak) return null;
    else if (token === '\\hfill') gap.isSpread = true;
    else if (token === '~') {
      points += SPACE;
      gap.canWrap = false;
    } else if (token === '\\quad') points += UNITS['em']!;
    else if (token === '\\qquad') points += 2 * UNITS['em']!;
    else {
      const [, number, unit = ''] = /\{\s*([\d.]+)\s*(\\?[a-z]+)/.exec(token)!;
      points += Number(number) * (UNITS[unit] ?? TEXT_WIDTH);
    }
  }
  if (gap.isBreak && !gap.canWrap) return null;
  // Such a space in the middle of a row goes below it, which is not worth drawing.
  if (gap.hasSpaceAbove && !gap.isBreak) return null;
  return { ...gap, width: points / TEXT_WIDTH, shrink: shrink / TEXT_WIDTH };
}

/** Whether a part fits in a row in which some of the width is used already. */
export const fitsInRow = (used: number, { width, shrink }: Gap, share: number): boolean =>
  used + width - shrink + share <= 1.0001;

/**
 * Finds the rows of a figure.
 *
 * @returns Null if Reda cannot tell where the parts are in the PDF.
 */
export function figureRows(
  text: string,
  { parts, isCentered }: { parts: readonly FigurePart[]; isCentered: boolean },
): FigureRow[] | null {
  if (parts.length === 0) return [];
  let row: FigureRow = { parts: [0], gaps: [], hasSpaceAbove: false };
  const rows = [row];
  let used = parts[0]!.share;
  for (let index = 1; index < parts.length; index++) {
    const { share, from } = parts[index]!;
    const gap = readGap(text.slice(parts[index - 1]!.to, from));
    if (!gap) return null;
    const { isBreak, isSpread, width, hasSpaceAbove } = gap;
    const fits = !isBreak && fitsInRow(used, gap, share);
    if (fits) {
      row.parts.push(index);
      row.gaps.push({ width, isSpread });
      used += width + share;
      continue;
    }
    if (!isBreak) {
      if (!gap.canWrap) return null;
      // LaTeX would stretch the spaces of such a row, or let it stick out.
      if (!isCentered && row.gaps.length > 0 && !row.gaps.some((other) => other.isSpread))
        return null;
    }
    row = { parts: [index], gaps: [], hasSpaceAbove };
    rows.push(row);
    used = share;
  }
  return rows;
}

/** The rows of a figure that is a node already, and therefore has rows that can be drawn. */
export const partRows = (text: string, figure: FigureNode): FigureRow[] =>
  figureRows(text, figure) ?? [];
