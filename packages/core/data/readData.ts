/**
 * Reads a data file (.csv or .tsv) for a table or a plot.
 *
 * There is no standard for these files. Excel writes semicolons and decimal commas in many
 * languages, and devices often add lines with units or notes above the numbers.
 */

import { parseCells } from '../latex/table.ts';

export type Separator = ',' | ';' | '\t';

/** A column that a plot can use. */
export interface DataColumn {
  /** Counted from 0. */
  index: number;
  name: string;
  /** One for each row; null where the file has no number. */
  values: (number | null)[];
}

export interface DataFile {
  separator: Separator;
  hasDecimalComma: boolean;
  /** Number of lines above the first number. */
  linesBefore: number;
  /** All cells, with the names of the columns in the first row if the file has them. */
  cells: string[][];
  hasNames: boolean;
  /** The columns that only have numbers. Empty if a plot cannot read this file. */
  columns: DataColumn[];
  /** Number of rows with numbers. */
  rowCount: number;
}

const POINT = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
const COMMA = /^[-+]?(?:\d+,?\d*|,\d+)(?:[eE][-+]?\d+)?$/;
/** Lines at the top that can hold names, units and notes. */
const MAX_LINES_BEFORE = 30;

/** Decodes a data file. Excel still writes the old Windows characters. */
export function decodeData(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Finds the character between the cells: the one that splits most lines in the same way. */
function separatorOf(lines: readonly string[]): Separator | null {
  // The first lines can be notes.
  const last = lines.slice(-Math.min(20, Math.ceil(lines.length / 2)));
  let best: { separator: Separator; count: number } | null = null;
  // With semicolons, any commas are decimal commas, so the order matters.
  for (const separator of ['\t', ';', ','] as const) {
    const counts = last.map((line) => line.split(separator).length - 1);
    const count = Math.min(...counts);
    if (count > 0 && !best) best = { separator, count };
  }
  return best?.separator ?? null;
}

/** "Time" and "s" from two lines become "Time (s)". */
function joinNames(lines: readonly string[][], column: number): string {
  const [name = '', unit = ''] = lines.map((cells) => cells[column]?.trim() ?? '');
  const plainUnit = unit.replace(/^[[(](.*)[\])]$/, '$1');
  return name && plainUnit ? `${name} (${plainUnit})` : name || plainUnit;
}

/** Reads a data file. Returns null if it is not a table with at least two columns. */
export function readData(text: string): DataFile | null {
  const allLines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const isUsed = (line: string) => line.trim() !== '';
  const separator = separatorOf(allLines.filter(isUsed));
  if (!separator) return null;

  // Read like LaTeX does it, which does not know quotes.
  const split = allLines.map((line) => line.split(separator).map((cell) => cell.trim()));
  const filled = (cells: string[]) => cells.filter((cell) => cell !== '');
  const isNumbers = (pattern: RegExp) => (cells: string[]) =>
    cells.some((cell) => pattern.test(cell)) &&
    filled(cells).filter((cell) => pattern.test(cell)).length * 2 >= filled(cells).length;
  const top = split.slice(0, MAX_LINES_BEFORE);
  const withPoint = top.findIndex(isNumbers(POINT));
  const withComma = separator === ',' ? -1 : top.findIndex(isNumbers(COMMA));
  const hasDecimalComma =
    withComma !== -1 &&
    split
      .slice(withComma)
      .some((cells) => cells.some((cell) => /,/.test(cell) && COMMA.test(cell)));
  const pattern = hasDecimalComma ? COMMA : POINT;
  const start = hasDecimalComma ? withComma : withPoint;

  // The names are in the lines directly above the numbers, at most one for units.
  const width = Math.max(...split.slice(Math.max(start, 0)).map((cells) => cells.length));
  const above = start === -1 ? [] : allLines.slice(0, start).filter(isUsed);
  const named = above
    .map((line) => parseCells(line, separator, true)?.[0] ?? [])
    .filter((cells) => filled(cells).length * 2 > width || cells.length === width)
    .slice(-2);
  const names = Array.from({ length: width }, (_, column) => joinNames(named, column));
  const hasNames = start === -1 || names.some((name) => name !== '');

  const body = parseCells(allLines.slice(Math.max(start, 0)).join('\n'), separator, true);
  if (!body) return null;
  const cells = start !== -1 && hasNames ? [names.slice(0, body[0]!.length), ...body] : body;

  const rows = start === -1 ? [] : split.slice(start).filter((row) => filled(row).length > 0);
  const isQuoted = start !== -1 && allLines.slice(start).some((line) => line.includes('"'));
  const columns = Array.from({ length: isQuoted ? 0 : width }, (_, index): DataColumn | null => {
    const values = rows.map((row) => row[index] ?? '');
    if (!values.some((value) => value) || !values.every((value) => !value || pattern.test(value)))
      return null;
    return {
      index,
      name: names[index] || `Column ${index + 1}`,
      values: values.map((value) => (value ? Number(value.replace(',', '.')) : null)),
    };
  }).filter((column) => column !== null);
  return {
    separator,
    hasDecimalComma,
    linesBefore: Math.max(start, 0),
    cells,
    hasNames,
    columns,
    rowCount: rows.length || cells.length - 1,
  };
}
