/**
 * Turns cells copied from a spreadsheet into a LaTeX table. Both views use this.
 *
 * Excel, Google Sheets, LibreOffice and tables on web pages all put the same simple text on
 * the clipboard: one line per row, with tabs between the cells.
 */

import { insertFloat } from './insertFloat.ts';
import type { LatexNode, Range } from './scanLatex.ts';
import { pasteText, type TextEdit } from './visualEdits.ts';

/** A number as people write it: with a sign, a currency, separators, an exponent or "%". */
const NUMBER = /^[-+−]?\s?[$€£]?\s?(?:\d[\d.,  ]*|[.,]\d+)(?:[eE][-+−]?\d+)?\s?%?$/;

/** True for a number, also with a currency or "%". */
export const isNumber = (value: string) => NUMBER.test(value);

/**
 * Splits copied text into cells.
 *
 * Empty rows and columns at the edges are left out, and short rows are filled up.
 *
 * @param separator The character between the cells.
 * @param keepsColumns Also keeps empty columns at the edges.
 * @returns Null if the text is not a table with at least two columns.
 */
export function parseCells(
  copied: string,
  separator = '\t',
  keepsColumns = false,
): string[][] | null {
  if (!copied.includes(separator)) return null;
  const rows: string[][] = [[]];
  // A cell with a line break or tab inside is in quotes, and its own quotes are doubled.
  // Any other quote is a normal character, for example in 5".
  const s = separator;
  const cell = new RegExp(`(?:"((?:[^"]|"")*)"(?=[${s}\\n]|$)|([^${s}\\n]*))(${s}|\\n|$)`, 'y');
  const text = copied.replace(/\r\n?/g, '\n');
  while (cell.lastIndex < text.length) {
    const [, quoted, plain, end] = cell.exec(text)!;
    const value = quoted === undefined ? plain! : quoted.replaceAll('""', '"');
    rows.at(-1)!.push(value.replace(/\s+/g, ' ').trim());
    if (end === '\n') rows.push([]);
    // A separator at the very end is followed by one more, empty cell.
    else if (end === separator && cell.lastIndex === text.length) rows.at(-1)!.push('');
  }

  const isUsed = (row: string[]) => row.some((value) => value !== '');
  const used = rows.flatMap((row, index) => (isUsed(row) ? [index] : []));
  const columns = rows.flatMap((row) => row.flatMap((value, index) => (value ? [index] : [])));
  if (used.length === 0) return null;
  const all = new Set(keepsColumns ? rows.flatMap((row) => [...row.keys()]) : columns);
  const first = Math.min(...all);
  const last = Math.max(...all);
  if (first === last) return null;
  return rows
    .slice(used[0], used.at(-1)! + 1)
    .map((row) => Array.from({ length: last - first + 1 }, (_, index) => row[first + index] ?? ''));
}

/** Writes one cell as LaTeX. */
export function cellToLatex(value: string): string {
  // A hyphen is too short for a minus sign.
  if (NUMBER.test(value)) return pasteText(value).replace(/^[-−]\s?/, '$-$');
  // Straight quotes have no direction in LaTeX. After a number they mean inches.
  const quoted = value.replace(/(^|[\s([])"(?=\S)/g, '$1“').replace(/(?<!\d)"/g, '”');
  // An "&" would start a new cell, also in a cell that already contains LaTeX.
  return pasteText(quoted).replace(/(?<!\\)&/g, '\\&');
}

/** Writes one row. */
function rowToLatex(cells: readonly string[]): string {
  // LaTeX would read [ or * at the start of a row as an option of the row before it.
  const row = cells.map(cellToLatex).join(' & ').replace(/^[[*]/, '{$&}');
  return `    ${row.trimStart()} \\\\`;
}

/**
 * Inserts copied cells as a table near the cursor; see insertFloat.
 *
 * Columns of numbers are aligned to the right. The first row becomes the heading, unless it
 * only has numbers.
 *
 * @param comment A comment to write in the table.
 */
export function insertTable(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  cells: readonly string[][],
  comment?: string,
): TextEdit | null {
  const isNumeric = (values: readonly string[]) =>
    values.some((value) => value !== '') &&
    values.every((value) => value === '' || NUMBER.test(value));
  const [first = [], ...others] = cells;
  const hasHeading = others.length > 0 && !isNumeric(first);
  const body = hasHeading ? others : cells;
  const alignment = first.map((_, column) =>
    isNumeric(body.map((row) => row[column]!)) ? 'r' : 'l',
  );

  let number = 1;
  while (text.includes(`{tab:table-${number}}`)) number++;
  return insertFloat(text, nodes, selection, {
    // The caption of a table goes above it, because readers start at the top.
    beforeCaption: ['\\begin{table}[htbp]', '  \\centering', '  \\caption{'].join('\n'),
    afterCaption: [
      '}',
      `  \\label{tab:table-${number}}`,
      ...(comment ? [`  ${comment}`] : []),
      // LaTeX only leaves space above a caption, so it would touch the first line.
      '  \\medskip',
      `  \\begin{tabular}{${alignment.join('')}}`,
      '    \\toprule',
      ...(hasHeading ? [rowToLatex(first), '    \\midrule'] : []),
      ...body.map(rowToLatex),
      '    \\bottomrule',
      '  \\end{tabular}',
      '\\end{table}',
    ].join('\n'),
    package: 'booktabs',
  });
}
