/**
 * Tables that know which data file they come from.
 *
 * A comment in the table names the file and a fingerprint of its content. When the file has
 * another content later, Reda offers to update the cells.
 */

import type { DataFile } from '../data/readData.ts';
import { scanLatex, type Range } from './scanLatex.ts';
import { cellToLatex } from './table.ts';
import type { TableCell, TableNode, TableRow } from './tableGrid.ts';
import type { TextChange, TextEdit } from './visualEdits.ts';

const COMMENT = /% Data from (.+) \(version ([0-9a-f]{8})\)/;

export interface LinkedTable {
  /** Path of the file, as in the document. */
  path: string;
  version: string;
  /** The place of the version in the text. */
  versionRange: Range;
  table: TableNode;
}

/** A cell with another value in the file. */
export interface CellChange {
  /** Counted from 1, without the heading. */
  row: number;
  column: string;
  /** Null for a new row. */
  before: string | null;
  /** Null for a row that is gone. */
  after: string | null;
}

/** Returns a short fingerprint of a file (FNV-1a). Line endings do not count. */
export function dataVersion(text: string): string {
  let hash = 0x811c9dc5;
  for (const char of text.replace(/\r\n?/g, '\n')) {
    hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** The comment for a table. */
export const linkComment = (path: string, text: string) =>
  `% Data from ${path} (version ${dataVersion(text)})`;

/** Lists the tables of a document that come from a file. */
export function linkedTables(text: string): LinkedTable[] {
  if (!COMMENT.test(text)) return [];
  return scanLatex(text).flatMap((node) => {
    if (node.kind !== 'table') return [];
    const match = COMMENT.exec(text.slice(node.from, node.to));
    if (!match) return [];
    const from = node.from + match.index + match[0].length - 1 - match[2]!.length;
    const versionRange = { from, to: from + match[2]!.length };
    return [{ path: match[1]!, version: match[2]!, versionRange, table: node }];
  });
}

interface CompleteRow {
  cells: TableCell[];
  ending: string;
}

const isComplete = (row: TableRow): row is CompleteRow => row.cells.every((cell) => cell !== null);

/** Remembers the file of now as the one that the user has seen. */
const acceptVersion = ({ versionRange }: LinkedTable, dataText: string): TextChange => ({
  ...versionRange,
  insert: dataVersion(dataText),
});

/** Leaves the table as it is until the file changes again. */
export const keepTable = (linked: LinkedTable, dataText: string): TextEdit => ({
  changes: [acceptVersion(linked, dataText)],
});

/**
 * Compares a table with its file. The heading stays, because people often write better names.
 *
 * @returns The different cells and the edit that updates them. Null if the table has other
 *   columns than the file, so that it is not clear which cell belongs where.
 */
export function updateTable(
  text: string,
  linked: LinkedTable,
  data: DataFile,
  dataText: string,
): { cells: CellChange[]; edit: TextEdit } | null {
  const { rows, columns } = linked.table.grid;
  if (data.cells[0]!.length !== columns.length) return null;
  const headings = data.hasNames ? 1 : 0;
  const old = rows.slice(headings).filter(isComplete);
  if (old.length === 0 || old.length !== rows.length - headings) return null;
  const wanted = data.cells.slice(headings);
  const names = columns.map(
    (_, column) => (headings && data.cells[0]![column]) || `Column ${column + 1}`,
  );

  const cells: CellChange[] = [];
  const changes: TextChange[] = [];
  const endOfRow = (row: CompleteRow) => row.cells.at(-1)!.outer.to + row.ending.length;
  for (const [index, row] of old.slice(0, wanted.length).entries()) {
    for (const [column, cell] of row.cells.entries()) {
      const before = text.slice(cell.from, cell.to);
      const value = wanted[index]![column]!;
      const code = cellToLatex(value);
      if (before === code) continue;
      cells.push({ row: index + 1, column: names[column]!, before, after: value });
      changes.push({ from: cell.from, to: cell.to, insert: code });
    }
  }
  const kept = old[Math.min(old.length, wanted.length) - 1]!;
  if (wanted.length < old.length) {
    changes.push({ from: endOfRow(kept), to: endOfRow(old.at(-1)!), insert: '' });
    for (const [index, row] of old.slice(wanted.length).entries()) {
      const before = row.cells.map((cell) => text.slice(cell.from, cell.to)).join(', ');
      cells.push({ row: wanted.length + index + 1, column: '', before, after: null });
    }
  } else if (wanted.length > old.length) {
    const added = wanted.slice(old.length);
    const lines = added.map((row) => `\n    ${row.map(cellToLatex).join(' & ')} \\\\`).join('');
    const at = endOfRow(kept);
    changes.push({ from: at, to: at, insert: (kept.ending ? '' : ' \\\\') + lines });
    for (const [index, row] of added.entries()) {
      cells.push({ row: old.length + index + 1, column: '', before: null, after: row.join(', ') });
    }
  }
  changes.push(acceptVersion(linked, dataText));
  return { cells, edit: { changes: changes.sort((a, b) => a.from - b.from) } };
}
