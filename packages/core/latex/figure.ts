/**
 * Figures: inserting one, and what the controls of a figure change in the code.
 *
 * Every function changes only the characters it is about, so a figure that was written by
 * hand keeps its own style. They only calculate changes; the editor applies them, so undo
 * works.
 */

import { insertFloat, loadPackage } from './insertFloat.ts';
import type { FigureNode, ImageOption, LatexNode, Range } from './scanLatex.ts';
import type { TextChange, TextEdit } from './visualEdits.ts';

/** The places in the PDF that the controls offer for a figure. */
export type PlacementChoice = 'near' | 'top' | 'here';

/** The size of an image, as far as it is known without the image itself. */
export type FigureSize =
  /** A part of the text width, where 1 is all of it. */
  | { kind: 'share'; share: number }
  /** A length in points of 1/72.27 inch, and how to show it, such as "8 cm". */
  | { kind: 'width' | 'height'; points: number; label: string }
  /** The size of the image itself, times a number. */
  | { kind: 'original'; scale: number }
  /** A size that only LaTeX can calculate. */
  | { kind: 'unknown'; label: string };

const PLACEMENT_CODE: Record<PlacementChoice, string> = {
  near: '[htbp]',
  top: '[t]',
  here: '[H]',
};

/** The units of LaTeX, in points. */
const POINTS: Readonly<Record<string, number>> = {
  pt: 1,
  bp: 72.27 / 72,
  in: 72.27,
  cm: 72.27 / 2.54,
  mm: 72.27 / 25.4,
  pc: 12,
};

const NUMBER = /^(?:\d+\.?\d*|\.\d+)$/;
const LENGTH = /^(\d+\.?\d*|\.\d+)\s*([a-z]{2})$/;
/** A part of the text width. Without a number it is all of it. */
const SHARE = /^(\d+\.?\d*|\.\d+|)\s*\\(?:linewidth|textwidth|columnwidth)$/;
/** The options that say how large the image is. */
const SIZE = new Set(['width', 'height', 'scale']);

/**
 * Inserts a figure near the cursor; see insertFloat.
 *
 * @param image Path of the image from the folder of the main document, with "/".
 */
export function insertFigure(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  image: string,
): TextEdit | null {
  const name = image.replace(/^.*\//, '').replace(/\.[^.]*$/, '');
  return insertFloat(text, nodes, selection, {
    beforeCaption: [
      '\\begin{figure}[htbp]',
      '  \\centering',
      `  \\includegraphics[width=0.8\\linewidth]{${image}}`,
      '  \\caption{',
    ].join('\n'),
    afterCaption: ['}', `  \\label{fig:${name}}`, '\\end{figure}'].join('\n'),
    package: 'graphicx',
  });
}

/** Returns the path of the image, as it is written in the document. */
export function figureImage(text: string, { image }: FigureNode): string {
  return text.slice(image.path.from, image.path.to).trim();
}

/** Describes the size of the image. */
export function figureSize({ image }: FigureNode): FigureSize {
  const valueOf = (name: string) => image.options.find(({ key }) => key === name)?.value;
  const width = valueOf('width');
  const share = SHARE.exec(width ?? '');
  if (share) return { kind: 'share', share: Number(share[1] || 1) };

  const written = width ?? valueOf('height');
  if (written !== undefined) {
    const [, number = '', unit = ''] = LENGTH.exec(written) ?? [];
    if (!POINTS[unit]) return { kind: 'unknown', label: written };
    const size = { points: Number(number) * POINTS[unit], label: `${number} ${unit}` };
    return width === undefined
      ? { kind: 'height', points: size.points, label: `${size.label} high` }
      : { kind: 'width', ...size };
  }
  const scale = valueOf('scale') ?? '1';
  return NUMBER.test(scale)
    ? { kind: 'original', scale: Number(scale) }
    : { kind: 'unknown', label: `scale ${scale}` };
}

/** Finds out which of the offered places a figure has. Null if it has another one. */
export function figurePlacement(text: string, { placement }: FigureNode): PlacementChoice | null {
  const code = text.slice(placement.from + 1, placement.to - 1);
  if (code === 't') return 'top';
  if (code === 'H') return 'here';
  // The order of the letters means nothing to LaTeX.
  return [...code].sort().join('') === 'bhpt' ? 'near' : null;
}

/**
 * Sets the width to a part of the text width.
 *
 * @param percent A whole number from 1 to 100.
 * @returns Null if the image has exactly this width already.
 */
export function setFigureWidth(
  text: string,
  { image }: FigureNode,
  percent: number,
): TextEdit | null {
  const { options, optionList, optionsAt } = image;
  const number = percent === 100 ? '' : String(percent / 100);
  if (!optionList) {
    return {
      changes: [{ from: optionsAt, to: optionsAt, insert: `[width=${number}\\linewidth]` }],
    };
  }
  const width = options.find(({ key }) => key === 'width');
  const oldNumber = SHARE.exec(width?.value ?? '')?.[1];
  const hasOtherSize = options.some((option) => option !== width && SIZE.has(option.key));
  if (width && oldNumber !== undefined && !hasOtherSize) {
    if (Number(oldNumber || 1) === percent / 100) return null;
    // Only the number, so that \textwidth, for example, stays.
    const from = width.valueFrom;
    return { changes: [{ from, to: from + oldNumber.length, insert: number }] };
  }

  // A height or a scale would contradict the width, so the new width replaces them.
  const unit = oldNumber === undefined ? '\\linewidth' : width!.value.slice(oldNumber.length);
  const newWidth = `width=${number}${unit.trim()}`;
  const codeOf = ({ from, to }: ImageOption) => text.slice(from, to).trim();
  const others = options.filter(({ key }) => !SIZE.has(key)).map(codeOf);
  return { changes: [{ ...optionList, insert: [newWidth, ...others].join(', ') }] };
}

/** Sets where LaTeX may put the figure. Returns null if it is there already. */
export function setFigurePlacement(
  text: string,
  nodes: readonly LatexNode[],
  figure: FigureNode,
  choice: PlacementChoice,
): TextEdit | null {
  if (figurePlacement(text, figure) === choice) return null;
  const changes: TextChange[] = [{ ...figure.placement, insert: PLACEMENT_CODE[choice] }];
  // The settings of an included file are in another file.
  const start = nodes.find((node) => node.kind === 'frame' && node.part === 'start');
  // LaTeX itself does not know [H].
  const load = choice === 'here' && start && loadPackage(text.slice(0, start.to), 'float');
  if (load) changes.unshift(load);
  return { changes };
}

/** Shows another image. The caption, the size and the label stay. */
export function setFigureImage({ image }: FigureNode, path: string): TextEdit {
  return { changes: [{ ...image.path, insert: path }] };
}

/** Adds an empty caption with the cursor in it. */
export function addCaption(text: string, { image }: FigureNode): TextEdit {
  const lineStart = text.lastIndexOf('\n', image.from - 1) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart, image.from))![0];
  // Directly after the image, because a label only works after the caption.
  const open = `\n${indent}\\caption{`;
  return {
    changes: [{ from: image.to, to: image.to, insert: `${open}}` }],
    cursor: image.to + open.length,
  };
}

/** Deletes a figure, with the cursor where it was. The image file stays. */
export function removeFigure(text: string, { from, to }: FigureNode): TextEdit {
  const before = /\s*$/.exec(text.slice(0, from))![0];
  const after = /^\s*/.exec(text.slice(to))![0];
  const range = { from: from - before.length, to: to + after.length };
  const breaksIn = (space: string) => space.split('\n').length - 1;
  // Text that was apart stays apart, but two empty lines in a row are of no use.
  const breaks = Math.min(Math.max(breaksIn(before), breaksIn(after)), 2);
  const indent = /[^\n]*$/.exec(after)![0];
  const insert = range.from === 0 ? '' : '\n'.repeat(breaks) + indent;
  return { changes: [{ ...range, insert }], cursor: range.from + insert.length };
}
