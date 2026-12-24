/**
 * Writes a plot that reads its numbers from a data file, with the package pgfplots.
 *
 * The numbers stay in the file, so the plot is right again after the next compile when the
 * file changes.
 */

import type { DataFile } from '../data/readData.ts';
import { insertFloat } from './insertFloat.ts';
import type { LatexNode, Range } from './scanLatex.ts';
import { cellToLatex } from './table.ts';
import type { TextEdit } from './visualEdits.ts';

export interface PlotOptions {
  /** Path of the data file, as LaTeX needs it. */
  path: string;
  /** Index of the column for the horizontal axis. */
  x: number;
  /** Indexes of the columns to draw. */
  ys: number[];
  xLabel: string;
  yLabel: string;
  style: 'line' | 'points' | 'both';
  caption: string;
}

/** More points than this are not visible, and make every compile slower. */
const MAX_POINTS = 5000;
const DRAWN_POINTS = 2000;

const STYLES = {
  line: 'mark=none',
  points: 'only marks, mark size=1.2pt',
  both: 'mark size=1.2pt',
};
const SEPARATORS = { ',': 'comma', ';': 'semicolon', '\t': 'tab' };

/** Writes a label. Powers such as m/s^2 and formulas between $ signs work. */
export function labelToLatex(label: string): string {
  return label
    .trim()
    .split(/(\$[^$]+\$|\^-?\d+)/)
    .map((part, index) =>
      index % 2 === 0 ? cellToLatex(part) : part.startsWith('$') ? part : `$^{${part.slice(1)}}$`,
    )
    .join('');
}

/** Inserts a figure with the plot near the cursor; see insertFloat. */
export function insertPlot(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  data: DataFile,
  options: PlotOptions,
): TextEdit | null {
  const { path, x, ys, style } = options;
  const isThinned = data.rowCount > MAX_POINTS;
  const reading = [
    // The names are skipped, because they can contain characters that LaTeX cannot read.
    'header=false',
    ...(data.linesBefore > 0 ? [`skip first n=${data.linesBefore}`] : []),
    `col sep=${SEPARATORS[data.separator]}`,
    ...(data.hasDecimalComma ? ['/pgf/number format/read comma as period'] : []),
    `x index=${x}`,
  ].join(', ');
  const thinning = isThinned
    ? `, each nth point=${Math.ceil(data.rowCount / DRAWN_POINTS)}, filter discard warning=false`
    : '';
  const nameOf = (index: number) => data.columns.find((column) => column.index === index)!.name;

  let number = 1;
  while (text.includes(`{fig:plot-${number}}`)) number++;
  const code = [
    '\\begin{figure}[htbp]',
    '  \\centering',
    '  \\begin{tikzpicture}',
    '    \\begin{axis}[',
    '      width=0.8\\linewidth,',
    '      height=0.5\\linewidth,',
    '      grid=major,',
    // A missing number leaves a gap in the line.
    `      unbounded coords=${isThinned ? 'discard' : 'jump'},`,
    `      xlabel={${labelToLatex(options.xLabel)}},`,
    `      ylabel={${labelToLatex(options.yLabel)}},`,
    '    ]',
    ...ys.flatMap((y) => [
      `      \\addplot+[${STYLES[style]}${thinning}]`,
      `        table[${reading}, y index=${y}] {${path}};`,
      ...(ys.length > 1 ? [`      \\addlegendentry{${labelToLatex(nameOf(y))}}`] : []),
    ]),
    '    \\end{axis}',
    '  \\end{tikzpicture}',
    `  \\caption{${labelToLatex(options.caption)}}`,
    `  \\label{fig:plot-${number}}`,
    '\\end{figure}',
  ].join('\n');
  return insertFloat(text, nodes, selection, {
    beforeCaption: code,
    afterCaption: '',
    package: 'pgfplots',
    // Without this, pgfplots places labels as it did in 2007.
    setup: '\\pgfplotsset{compat=1.17}',
  });
}
