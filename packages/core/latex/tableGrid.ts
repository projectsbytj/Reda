/**
 * Reads a LaTeX table as a grid of cells, and changes single cells, rows and columns.
 *
 * Only tables that a simple grid shows correctly are read. A table with joined cells, colors
 * or anything else that is unusual stays code, so that no edit can damage it.
 */

import { groupEnd } from './commands.ts';
import { loadPackage } from './insertFloat.ts';
import { scanLatex, type LatexNode, type Range } from './scanLatex.ts';
import type { TextChange, TextEdit } from './visualEdits.ts';
import { DEFAULT_FONTS, keepInCode, readCharacters, type DocumentFonts } from './characters.ts';
import { cellToLatex } from './table.ts';

export type ColumnAlignment = 'l' | 'c' | 'r';

export interface TableCell extends Range {
  /** The cell with the spaces around it. */
  outer: Range;
}

export interface TableRow {
  /** Null for cells that LaTeX fills up, because the row has fewer cells than the table. */
  cells: (TableCell | null)[];
  /** The code after the cells, for example "\\" or "\\[2pt]". Empty if there is none. */
  ending: string;
}

/** The cells of a table and the code between them. */
export interface TableGrid {
  /** The inside of the braces with the columns, for example "lcr". */
  spec: Range;
  /** The type of each column, such as "l" or "p{3cm}". */
  columns: string[];
  /** The code around the columns, such as "|". There is one more than there are columns. */
  borders: string[];
  /** Everything between the head of the table and its \end. */
  body: Range;
  rows: TableRow[];
  /** The lines above each row, and below the last one. There is one more than there are rows. */
  rules: string[][];
  /** The same heading again, for the other pages of a long table. */
  repeated: { row: TableRow; range: Range } | null;
}

/** A table that is shown as a grid with its caption. */
export interface TableNode extends Range {
  kind: 'table';
  /** True for a table that continues on the next page. */
  isLong: boolean;
  /** True if it is in a table environment, which can have a caption and moves to a good place. */
  isFloat: boolean;
  isCentered: boolean;
  /** The text of the caption, which is the only part that is normal text of the editor. */
  caption: Range | null;
  /** Position of the grid itself, to know on which side of it the caption is. */
  gridFrom: number;
  grid: TableGrid;
}

const RULE =
  /^\\(?:toprule|midrule|bottomrule|hline|addlinespace|endfirsthead|endhead)(?![a-zA-Z@])[ \t]*(?:\[[^\]\n]*\])?/;
/** Commands in a cell that change the grid, or that a cell cannot show. */
const UNUSUAL =
  /^\\(?:begin|end|multicolumn|multirow|multirowcell|cline|cmidrule|specialrule|rowcolor|cellcolor|columncolor|verb|tabularnewline|noalign|omit|par|item|caption|kill|endfoot|endlastfoot|toprule|midrule|bottomrule|hline|endhead|endfirsthead)(?![a-zA-Z@])/;
/** Code in a table environment that says nothing about the grid. */
const HARMLESS =
  /^%[^\n]*|^\\(?:(?:small|med|big)skip|tiny|scriptsize|footnotesize|small|normalsize|large|sffamily)(?![a-zA-Z@])|^\\(?:vspace\*?|setlength\s*\{?\\[a-z]+\}?|renewcommand\s*\{?\\arraystretch\}?)\s*\{[^{}%]*\}/;

/**
 * Code that Reda writes in front of a long table without a caption, such as a list of symbols.
 * LaTeX counts every long table, so the next table would otherwise be Table 2. In front of the
 * table instead of after it, no two tables have the same name for the links in the PDF.
 */
export const NOT_COUNTED = '\\addtocounter{table}{-1}';

/**
 * Reads a table environment, a long table or a bare tabular.
 *
 * @param name Name of the environment.
 * @param from Where its \begin starts.
 * @param beginTo Where its \begin{...} ends.
 * @param end Its \end{...}.
 * @returns Null for a table that a grid could not show correctly.
 */
export function readTable(
  text: string,
  name: string,
  from: number,
  beginTo: number,
  end: Range,
): TableNode | null {
  // The grid takes complete lines, so nothing else may be on them.
  const lineStart = text.lastIndexOf('\n', from - 1) + 1;
  const nextBreak = text.indexOf('\n', end.to);
  const lineEnd = nextBreak === -1 ? text.length : nextBreak;
  if (text.slice(lineStart, from).trim() || text.slice(end.to, lineEnd).trim()) return null;

  const range = { kind: 'table' as const, from, to: end.to };
  if (name === 'longtable') {
    const head = readHead(text, beginTo, end.from);
    if (!head) return null;
    const title = readLongCaption(text, head.to, end.from);
    if (!title) return null;
    const grid = readGrid(text, head, { from: title.to, to: end.from }, true);
    const { caption } = title;
    return (
      grid && {
        ...range,
        isLong: true,
        isFloat: false,
        isCentered: true,
        caption,
        gridFrom: title.to,
        grid,
      }
    );
  }
  if (name === 'tabular') {
    const head = readHead(text, beginTo, end.from);
    const grid = head && readGrid(text, head, { from: head.to, to: end.from }, false);
    return (
      grid && {
        ...range,
        isLong: false,
        isFloat: false,
        isCentered: false,
        caption: null,
        gridFrom: from,
        grid,
      }
    );
  }

  let grid: TableGrid | null = null;
  let gridFrom = from;
  let caption: Range | null = null;
  let isCentered = false;
  let at = beginTo;
  if (text[at] === '[') at = (groupEnd(text, at + 1, ']', end.from) ?? end.from) + 1;
  while (at < end.from) {
    const rest = text.slice(at, end.from);
    const skipped = /^\s+/.exec(rest) ?? HARMLESS.exec(rest);
    if (skipped) {
      at += skipped[0].length;
      continue;
    }
    if (/^\\centering(?![a-zA-Z@])/.test(rest)) {
      isCentered = true;
      at += '\\centering'.length;
      continue;
    }
    const title = readCaption(text, at, end.from);
    if (title) {
      if (title.caption && caption) return null;
      caption ??= title.caption;
      at = title.to;
      continue;
    }
    const begin = /^\\begin\{tabular\}/.exec(rest);
    const close = rest.indexOf('\\end{tabular}');
    if (!begin || close === -1 || grid) return null;
    const head = readHead(text, at + begin[0].length, end.from);
    grid = head && readGrid(text, head, { from: head.to, to: at + close }, false);
    if (!grid) return null;
    gridFrom = at;
    at += close + '\\end{tabular}'.length;
  }
  return grid && { ...range, isLong: false, isFloat: true, isCentered, caption, gridFrom, grid };
}

/** Reads \caption{...} or \label{...}. Returns null if something else is here. */
function readCaption(
  text: string,
  from: number,
  limit: number,
): { caption: Range | null; to: number } | null {
  const command = /^\\(caption\*?|label)(?![a-zA-Z@*])/.exec(text.slice(from, from + 12));
  if (!command) return null;
  let at = from + command[0].length;
  if (text[at] === '[') at = (groupEnd(text, at + 1, ']', limit) ?? limit) + 1;
  const close = text[at] === '{' ? groupEnd(text, at + 1, '}', limit) : null;
  if (close === null) return null;
  if (command[1] === 'label') return { caption: null, to: close + 1 };
  const code = text.slice(at + 1, close);
  if (/\n[ \t]*\n|(?<!\\)%|\\(?:begin|end|item|par|caption)\b|\\\[|\$\$/.test(code)) return null;
  // Line breaks at the edges only make the code readable.
  const before = /^\s*\n\s*/.exec(code)?.[0].length ?? 0;
  const after = /\s*\n\s*$/.exec(code.slice(before))?.[0].length ?? 0;
  return { caption: { from: at + 1 + before, to: close - after }, to: close + 1 };
}

/** Reads the caption of a long table, which is in its first row. */
function readLongCaption(
  text: string,
  from: number,
  limit: number,
): { caption: Range | null; to: number } | null {
  let caption: Range | null = null;
  let at = from;
  let hasTitle = false;
  for (;;) {
    const space = /^\s*/.exec(text.slice(at, limit))![0].length;
    const title = readCaption(text, at + space, limit);
    if (!title) break;
    if (title.caption && caption) return null;
    caption ??= title.caption;
    hasTitle = true;
    at = title.to;
  }
  if (!hasTitle) return { caption, to: from };
  const ending = /^\s*\\\\(?:\[[^\]\n]*\])?/.exec(text.slice(at, limit));
  return ending && { caption, to: at + ending[0].length };
}

type Head = Pick<TableGrid, 'spec' | 'columns' | 'borders'> & { to: number };

/** Reads the columns, such as [c]{|l|c|}. */
function readHead(text: string, from: number, limit: number): Head | null {
  let at = from + /^\s*/.exec(text.slice(from, limit))![0].length;
  if (text[at] === '[') at = (groupEnd(text, at + 1, ']', limit) ?? limit) + 1;
  if (text[at] !== '{') return null;
  const close = groupEnd(text, at + 1, '}', limit);
  if (close === null) return null;
  const spec = { from: at + 1, to: close };
  const columns: string[] = [];
  const borders = [''];
  const token = /\s+|\||@\{[^{}]*\}|[lcr]|[pmb]\{[^{}]*\}/y;
  const code = text.slice(spec.from, spec.to);
  while (token.lastIndex < code.length) {
    const part = token.exec(code)?.[0];
    if (part === undefined) return null;
    if (/^[lcrpmb]/.test(part)) {
      columns.push(part);
      borders.push('');
    } else borders[borders.length - 1] += part.trim();
  }
  return columns.length > 0 ? { spec, columns, borders, to: close + 1 } : null;
}

/** Reads the rows and the lines between them. */
function readGrid(text: string, head: Head, body: Range, isLong: boolean): TableGrid | null {
  const rows: (TableRow & { from: number; to: number })[] = [];
  const rules: string[][] = [[]];
  let at = body.from;
  while (at < body.to) {
    const rest = text.slice(at, body.to);
    const space = /^\s+/.exec(rest);
    if (space) {
      at += space[0].length;
      continue;
    }
    const rule = RULE.exec(rest);
    if (rule) {
      rules.at(-1)!.push(rule[0].trim());
      at += rule[0].length;
      continue;
    }
    // The indentation belongs to the first cell.
    const row = readRow(text, at, body.to, head.columns.length);
    if (!row) return null;
    rows.push({ ...row, from: at });
    rules.push([]);
    at = row.to;
  }
  if (rows.length === 0) return null;

  const { spec, columns, borders } = head;
  const isHeadEnd = (name: string) => rules.findIndex((codes) => codes.includes(name));
  const firstEnd = isHeadEnd('\\endfirsthead');
  const headEnd = isHeadEnd('\\endhead');
  if (firstEnd === -1 && headEnd === -1)
    return { spec, columns, borders, body, rows, rules, repeated: null };
  if (!isLong) return null;
  if (firstEnd === -1) {
    return headEnd === 1 ? { spec, columns, borders, body, rows, rules, repeated: null } : null;
  }
  // The heading of the first page and the one of the others have to be the same, because the
  // grid shows only one.
  const [first, second] = rows;
  const codeOf = (row: TableRow) =>
    row.cells.map((cell) => cell && text.slice(cell.from, cell.to)).join('\n');
  const splitAt = rules[1]!.indexOf('\\endfirsthead');
  const ruleBelow = rules[1]!.slice(0, splitAt);
  if (firstEnd !== 1 || headEnd !== 2 || !first || !second || codeOf(first) !== codeOf(second)) {
    return null;
  }
  if (rules[2]!.at(-1) !== '\\endhead' || rules[2]!.slice(0, -1).join() !== ruleBelow.join()) {
    return null;
  }
  if (rules[1]!.slice(splitAt + 1).join() !== rules[0]!.join()) return null;
  return {
    spec,
    columns,
    borders,
    body,
    rows: [first, ...rows.slice(2)],
    rules: [rules[0]!, ruleBelow, ...rules.slice(3)],
    repeated: { row: second, range: { from: second.from, to: second.to } },
  };
}

/** Reads one row up to its "\\". */
function readRow(
  text: string,
  from: number,
  limit: number,
  columns: number,
): (TableRow & { to: number }) | null {
  const cells: TableCell[] = [];
  let start = from;
  let braces = 0;
  const finish = (to: number) => {
    const code = text.slice(start, to);
    const before = code.length - code.trimStart().length;
    const isEmpty = before === code.length;
    // Text in an empty cell keeps one space to the "&" before it.
    const cellFrom = start + (isEmpty && cells.length > 0 ? Math.min(1, before) : before);
    const cellTo = isEmpty ? cellFrom : start + code.trimEnd().length;
    cells.push({ from: cellFrom, to: cellTo, outer: { from: start, to } });
    start = to + 1;
  };
  let at = from;
  let ending = '';
  while (at < limit) {
    const char = text[at]!;
    if (char === '%') return null;
    if (char === '\\') {
      if (text[at + 1] === '\\' && braces === 0) {
        ending = /^\\\\\*?(?:\s*\[[^\]\n]*\])?/.exec(text.slice(at, limit))![0];
        break;
      }
      if (UNUSUAL.test(text.slice(at, at + 20))) return null;
      at += 2;
      continue;
    }
    if (char === '{') braces++;
    else if (char === '}' && --braces < 0) return null;
    else if (char === '&' && braces === 0) finish(at);
    else if (char === '\n' && /^\n[ \t]*\n/.test(text.slice(at, limit))) return null;
    at++;
  }
  if (braces !== 0) return null;
  finish(at);
  if (cells.length > columns) return null;
  const all = Array.from({ length: columns }, (_, index) => cells[index] ?? null);
  return { cells: all, ending, to: at + ending.length };
}

/** The LaTeX code of a cell. */
export function cellCode(text: string, grid: TableGrid, row: number, column: number): string {
  const cell = grid.rows[row]?.cells[column];
  return cell ? text.slice(cell.from, cell.to) : '';
}

/** Spaces and marks that would not come out the same after typing. */
const NOT_TYPED = new Set(['', '↵', '\u2009', '\u2003', '\u2003\u2003']);

/** Turns the code of a cell into plain text. Null if it is more than text. */
function readPlain(code: string): string | null {
  // Reda writes a minus sign this way, and protects a bracket at the start of a row.
  const text = code.replace(/^\$-\$/, '-').replace(/^\{([[*])\}/, '$1');
  let result = '';
  let at = 0;
  for (const node of [...scanLatex(text), null]) {
    const between = text.slice(at, node?.from);
    if (/[\\{}^_&#$%]/.test(between)) return null;
    result += between;
    if (!node) break;
    if (node.kind !== 'symbol' || NOT_TYPED.has(node.text)) return null;
    result += node.text;
    at = node.to;
  }
  return result.replace(/\s*\n\s*/g, ' ');
}

/**
 * Returns the text of a cell as people write it, or null if only its code is complete, for
 * example because of a formula.
 */
export function plainCell(code: string, fonts: DocumentFonts = DEFAULT_FONTS): string | null {
  const value = readPlain(readCharacters(code, fonts));
  // Typing the same text must give the same cell.
  return value !== null &&
    readPlain(readCharacters(writeCell(value, false, fonts), fonts)) === value
    ? value
    : null;
}

/** Writes what the user typed into a cell. */
export function writeCell(
  typed: string,
  isCode: boolean,
  fonts: DocumentFonts = DEFAULT_FONTS,
): string {
  const value = typed.replace(/\s*\n\s*/g, ' ').trim();
  const code = isCode
    ? value.replace(/(?<!\\)&/g, '\\&')
    : cellToLatex(value).replaceAll('\u00a0', '~');
  return keepInCode(code, fonts);
}

/** LaTeX would read [ or * at the start of a row as an option of the row before it. */
const guard = (code: string, column: number) =>
  column === 0 ? code.replace(/^[[*]/, '{$&}') : code;

/** Changes the code of one cell. Returns null if it stays the same. */
export function setCell(
  text: string,
  { grid }: TableNode,
  row: number,
  column: number,
  code: string,
): TextEdit | null {
  const target = grid.rows[row];
  if (!target || column >= grid.columns.length) return null;
  const insert = guard(code, column);
  if (cellCode(text, grid, row, column) === insert) return null;
  const changes = [changeCell(target, column, insert)];
  if (row === 0 && grid.repeated) changes.push(changeCell(grid.repeated.row, column, insert));
  return { changes };
}

function changeCell({ cells }: TableRow, column: number, insert: string): TextChange {
  const cell = cells[column];
  if (!cell) {
    const missing = cells.indexOf(null);
    const last = cells[missing - 1]!;
    return {
      from: last.to,
      to: last.outer.to,
      insert: `${' &'.repeat(column - missing + 1)} ${insert} `,
    };
  }
  const { from, to, outer } = cell;
  if (from < to) return { from, to, insert };
  const before = from === outer.from && column > 0 ? ' ' : '';
  return { from, to, insert: `${before}${insert}${to === outer.to ? ' ' : ''}` };
}

/** Everything about a table that its rows and columns consist of. */
interface Model {
  columns: string[];
  borders: string[];
  rows: { cells: string[]; ending: string }[];
  rules: string[][];
}

function modelOf(text: string, grid: TableGrid): Model {
  return {
    columns: [...grid.columns],
    borders: [...grid.borders],
    rules: grid.rules.map((codes) => [...codes]),
    rows: grid.rows.map((row, index) => ({
      cells: grid.columns.map((_, column) => cellCode(text, grid, index, column)),
      ending: row.ending || '\\\\',
    })),
  };
}

/** Writes the columns and the rows again. */
function write(text: string, { grid }: TableNode, model: Model): TextEdit {
  const { columns, borders, rows, rules } = model;
  const spec = borders.map((border, index) => border + (columns[index] ?? '')).join('');
  const endLine = text.lastIndexOf('\n', grid.body.to - 1) + 1;
  const outer = /^[ \t]*/.exec(text.slice(endLine, grid.body.to))![0];
  const indent = `\n${outer}  `;
  const lineOf = ({ cells, ending }: Model['rows'][number]) =>
    `${cells.map(guard).join(' & ')} ${ending}`.trimStart();
  let body = '';
  const add = (code: string) => (body += indent + code);
  rows.forEach((row, index) => {
    rules[index]!.forEach(add);
    if (index === 1 && grid.repeated) {
      add('\\endfirsthead');
      rules[0]!.forEach(add);
      add(lineOf(rows[0]!));
      rules[1]!.forEach(add);
      add('\\endhead');
    }
    add(lineOf(row));
  });
  rules[rows.length]!.forEach(add);
  const changes = [{ ...grid.body, insert: `${body}\n${outer}` }];
  if (spec !== text.slice(grid.spec.from, grid.spec.to)) {
    changes.unshift({ ...grid.spec, insert: spec });
  }
  return { changes };
}

/** The lines between all normal rows, such as \hline in a table with a complete grid. */
function commonRule(rules: readonly string[][]): string[] {
  // The line below the first row can be the one of a heading.
  const [first = rules[0]!, ...others] = rules.slice(2, -1);
  const isSame = others.every((codes) => codes.join() === first.join());
  return isSame ? [...first] : [];
}

/** Whether the first row is a heading, with a line below it that the other rows do not have. */
export function hasHeading({ rules, rows }: TableGrid): boolean {
  if (rows.length < 2 || rules[1]!.length === 0) return false;
  return rules[1]!.join() !== commonRule(rules).join();
}

/**
 * Adds an empty row.
 *
 * @param index The row that the new one comes before; the number of rows for the end.
 */
export function insertRow(text: string, table: TableNode, index: number): TextEdit {
  const model = modelOf(text, table.grid);
  const { rows, rules } = model;
  const line = commonRule(rules);
  const isEnd = index >= rows.length;
  // A line below the heading stays there, and the line at the bottom stays last.
  const at = isEnd ? rows.length : index === 0 && hasHeading(table.grid) ? 2 : index + 1;
  rules.splice(at, 0, line);
  rows.splice(index, 0, { cells: model.columns.map(() => ''), ending: '\\\\' });
  return write(text, table, model);
}

/** Removes a row. Returns null for the last one, because a table needs one. */
export function removeRow(text: string, table: TableNode, index: number): TextEdit | null {
  const model = modelOf(text, table.grid);
  const { rows, rules } = model;
  if (rows.length < 2 || !rows[index]) return null;
  if (table.grid.repeated && rows.length < 3) return null;
  if (index === rows.length - 1) rules.splice(index, 1);
  else if (index === 0 && hasHeading(table.grid)) rules.splice(rows.length > 2 ? 2 : 1, 1);
  else {
    const [after = []] = rules.splice(index + 1, 1);
    if (rules[index]!.length === 0) rules[index] = after;
  }
  rows.splice(index, 1);
  return write(text, table, model);
}

/**
 * Writes the rows below the heading again: some of them, in another order, or new ones.
 *
 * It also works for a long list that was split into several tables below each other, which LaTeX
 * can put on several pages. They are split again when the number of rows is different.
 *
 * @param tables One table, or the parts of a split one.
 * @param headings How many rows at the top stay.
 * @param rows The number of an old row, counted through all parts from the first one below the
 *   heading, or the code of the cells of a new row.
 * @param partLength How many rows a part of a bare tabular may have.
 */
export function setBodyRows(
  text: string,
  tables: readonly TableNode[],
  headings: number,
  rows: readonly (number | readonly string[])[],
  partLength: number,
): TextEdit {
  const first = tables[0]!;
  const models = tables.map(({ grid }) => modelOf(text, grid));
  const { columns, borders } = models[0]!;
  const oldRows = models.flatMap((model) => model.rows);
  /** The lines above each row. */
  const oldRules = models.flatMap((model) => model.rules.slice(0, -1));
  const bottom = models.at(-1)!.rules.at(-1)!;
  // One row alone does not say what is between two of them.
  const between = oldRows.length - headings > 1 ? commonRule([...oldRules, bottom]) : [];
  const head = oldRows.slice(0, headings);
  const emptyRow = columns.map(() => '');
  const body = (rows.length > 0 ? rows : [emptyRow]).map((row) =>
    typeof row === 'number'
      ? {
          row: oldRows[headings + row]!,
          rules: row === 0 ? between : oldRules[headings + row]!,
        }
      : {
          row: { cells: columns.map((_, column) => row[column] ?? ''), ending: '\\\\' },
          rules: between,
        },
  );
  // Above the first row are the lines of the top or below the heading.
  body[0]!.rules = oldRules[headings] ?? bottom;
  const all = {
    rows: [...head, ...body.map(({ row }) => row)],
    rules: [...oldRules.slice(0, headings), ...body.map(({ rules }) => rules), bottom],
  };
  if (first.isLong || first.isFloat || (tables.length === 1 && all.rows.length <= partLength)) {
    return write(text, first, { columns, borders, ...all });
  }
  const spec = borders.map((border, index) => border + (columns[index] ?? '')).join('');
  const indent = /[ \t]*$/.exec(text.slice(0, first.from))![0];
  const parts: string[] = [];
  for (let from = 0; from < all.rows.length; from += partLength) {
    const part = all.rows.slice(from, from + partLength);
    const lines = part.flatMap(({ cells, ending }, index) => [
      ...all.rules[from + index]!,
      `${cells.map(guard).join(' & ')} ${ending}`.trimStart(),
    ]);
    if (from + partLength >= all.rows.length) lines.push(...bottom);
    parts.push(
      [`\\begin{tabular}{${spec}}`, ...lines.map((code) => `  ${code}`), '\\end{tabular}'].join(
        `\n${indent}`,
      ),
    );
  }
  return {
    changes: [{ from: first.from, to: tables.at(-1)!.to, insert: parts.join(`\n\n${indent}`) }],
  };
}

/** Moves an element of a list to another place. */
function move<T>(list: T[], from: number, to: number): void {
  list.splice(to, 0, ...list.splice(from, 1));
}

/** Moves a row. The lines between the rows stay where they are. */
export function moveRow(text: string, table: TableNode, from: number, to: number): TextEdit | null {
  const model = modelOf(text, table.grid);
  if (from === to || !model.rows[from] || !model.rows[to]) return null;
  move(model.rows, from, to);
  return write(text, table, model);
}

/** Adds an empty column before another one, or at the end. */
export function insertColumn(text: string, table: TableNode, index: number): TextEdit {
  const model = modelOf(text, table.grid);
  const { columns, borders, rows } = model;
  const inner = borders.slice(1, -1);
  const isSame = inner.every((border) => border === inner[0]);
  // With a single column, the lines at its sides say how the table looks.
  const border = inner.length > 0 ? (isSame ? inner[0]! : '') : borders[0] === '|' ? '|' : '';
  borders.splice(index >= columns.length ? columns.length : index + 1, 0, border);
  const neighbor = columns[Math.min(index, columns.length - 1)]!;
  columns.splice(index, 0, /^[lcr]$/.test(neighbor) ? neighbor : 'l');
  for (const { cells } of rows) cells.splice(index, 0, '');
  return write(text, table, model);
}

/** Removes a column. Returns null for the last one. */
export function removeColumn(text: string, table: TableNode, index: number): TextEdit | null {
  const model = modelOf(text, table.grid);
  const { columns, borders, rows } = model;
  if (columns.length < 2 || !columns[index]) return null;
  borders.splice(index === columns.length - 1 ? index : index + 1, 1);
  columns.splice(index, 1);
  for (const { cells } of rows) cells.splice(index, 1);
  return write(text, table, model);
}

/** Moves a column with its alignment. */
export function moveColumn(
  text: string,
  table: TableNode,
  from: number,
  to: number,
): TextEdit | null {
  const model = modelOf(text, table.grid);
  if (from === to || !model.columns[from] || !model.columns[to]) return null;
  move(model.columns, from, to);
  for (const { cells } of model.rows) move(cells, from, to);
  return write(text, table, model);
}

/** The alignment of a column. Null for a column with a fixed width. */
export function columnAlignment({ columns }: TableGrid, index: number): ColumnAlignment | null {
  const type = columns[index] ?? '';
  return type === 'l' || type === 'c' || type === 'r' ? type : null;
}

/** Aligns a column. */
export function alignColumn(
  { grid }: TableNode,
  index: number,
  alignment: ColumnAlignment,
): TextEdit | null {
  if (!grid.columns[index] || grid.columns[index] === alignment) return null;
  const columns = grid.columns.with(index, alignment);
  const insert = grid.borders.map((border, at) => border + (columns[at] ?? '')).join('');
  return { changes: [{ ...grid.spec, insert }] };
}

/** Puts a line below the first row, or removes it. */
export function setHeadingRow(text: string, table: TableNode, isHeading: boolean): TextEdit | null {
  if (hasHeading(table.grid) === isHeading || table.grid.rows.length < 2) return null;
  // The heading of a long table is on every page, so it cannot be removed alone.
  if (table.grid.repeated) return null;
  const model = modelOf(text, table.grid);
  const { rules, rows } = model;
  const line = rows.length > 2 ? commonRule(rules) : [];
  if (!isHeading) rules[1] = [...line, ...rules[1]!.filter((code) => code === '\\endhead')];
  else if (rules[1]!.length > 0) rules[1] = [...rules[1]!, '\\hline'];
  else rules[1] = [rules.flat().includes('\\toprule') ? '\\midrule' : '\\hline'];
  return write(text, table, model);
}

/** Writes copied cells into a table, starting at a cell. The table grows as needed. */
export function fillCells(
  text: string,
  table: TableNode,
  row: number,
  column: number,
  cells: readonly (readonly string[])[],
): TextEdit {
  const model = modelOf(text, table.grid);
  const { rows, rules, columns, borders } = model;
  const width = column + Math.max(...cells.map((values) => values.length));
  while (columns.length < width) {
    borders.splice(columns.length, 0, columns.length > 1 ? borders[1]! : '');
    columns.push('l');
    for (const target of rows) target.cells.push('');
  }
  while (rows.length < row + cells.length) {
    rules.splice(rows.length, 0, commonRule(rules));
    rows.push({ cells: columns.map(() => ''), ending: '\\\\' });
  }
  cells.forEach((values, down) =>
    values.forEach((value, right) => {
      rows[row + down]!.cells[column + right] = cellToLatex(value);
    }),
  );
  return write(text, table, model);
}

/** Whether a table can become a long one, or a long one a normal one again. */
export function canChangeLength(text: string, { isLong, isFloat, grid }: TableNode): boolean {
  // LaTeX has no long tables in a text with two columns.
  if (/\\documentclass\s*\[[^\]]*\btwocolumn\b/.test(text)) return false;
  return isLong || (isFloat && grid.rows.length > 1);
}

/**
 * Lets a table continue on the next page, or puts it on one page again.
 *
 * On every page, a long table starts with its heading.
 */
export function setLong(
  text: string,
  nodes: readonly LatexNode[],
  table: TableNode,
  isLong: boolean,
): TextEdit | null {
  if (table.isLong === isLong || !canChangeLength(text, table)) return null;
  const { grid, caption, from, to } = table;
  const { columns, borders, rows, rules } = modelOf(text, grid);
  const spec = borders.map((border, index) => border + (columns[index] ?? '')).join('');
  const code = text.slice(from, to);
  const title = caption && text.slice(caption.from, caption.to);
  const label = /\\label\s*\{[^{}]*\}/.exec(
    text.slice(from, grid.spec.from) +
      text.slice(grid.spec.to, grid.body.from) +
      text.slice(grid.body.to, to),
  )?.[0];
  const lineOf = ({ cells, ending }: Model['rows'][number]) =>
    `${cells.map(guard).join(' & ')} ${ending}`.trimStart();
  const indent = (lines: readonly string[], space: string) => lines.map((line) => space + line);
  const [first, ...others] = rows;
  const bodyLines = others.flatMap((row, index) => [
    // The lines below the heading are written with the heading.
    ...(index === 0 ? [] : rules[index + 1]!),
    lineOf(row),
  ]);
  const below = rules[1]!.filter((rule) => rule !== '\\endhead');
  const top = [...rules[0]!, lineOf(first!), ...below];
  const bottom = rules[rows.length]!;

  let lines: string[];
  if (isLong) {
    const names = [title === null ? '' : `\\caption{${title}}`, label ?? ''].join('');
    const isRepeated = below.length > 0;
    lines = [
      `\\begin{longtable}{${spec}}`,
      ...(names ? [`  ${names}\\\\`] : []),
      ...indent(isRepeated ? [...top, '\\endfirsthead', ...top, '\\endhead'] : top, '  '),
      ...indent([...bodyLines, ...bottom], '  '),
      '\\end{longtable}',
    ];
  } else {
    lines = [
      '\\begin{table}[htbp]',
      '  \\centering',
      ...(title === null ? [] : [`  \\caption{${title}}`]),
      ...(label ? [`  ${label}`] : []),
      ...(title === null ? [] : ['  \\medskip']),
      `  \\begin{tabular}{${spec}}`,
      ...indent([...top, ...bodyLines, ...bottom], '    '),
      '  \\end{tabular}',
      '\\end{table}',
    ];
  }
  const insert = lines.join('\n');
  if (insert === code) return null;
  const changes: TextChange[] = [{ from, to, insert }];
  const start = nodes.find((node) => node.kind === 'frame' && node.part === 'start');
  const load = isLong && start && loadPackage(text.slice(0, start.to), 'longtable');
  if (load) changes.unshift(load);
  return { changes };
}

/** Adds an empty caption with the cursor in it. */
export function addTableCaption(text: string, table: TableNode): TextEdit {
  const { from, to, gridFrom, isFloat, isLong } = table;
  if (isLong) {
    const open = '\n  \\caption{';
    // With a caption, the table has a number like all others.
    const counted = text.startsWith(NOT_COUNTED, from) ? NOT_COUNTED.length : 0;
    return {
      changes: [
        ...(counted > 0 ? [{ from, to: from + counted, insert: '' }] : []),
        { from: gridFrom, to: gridFrom, insert: `${open}}\\\\` },
      ],
      cursor: gridFrom - counted + open.length,
    };
  }
  if (isFloat) {
    const open = '\\caption{';
    const lineStart = text.lastIndexOf('\n', gridFrom - 1) + 1;
    const indent = /^[ \t]*/.exec(text.slice(lineStart, gridFrom))![0];
    return {
      changes: [
        { from: gridFrom, to: gridFrom, insert: `${open}}\n${indent}\\medskip\n${indent}` },
      ],
      cursor: gridFrom + open.length,
    };
  }
  // Only a table environment can have a caption.
  const open = '\\begin{table}[htbp]\n  \\centering\n  \\caption{';
  const code = text.slice(from, to).replaceAll('\n', '\n  ');
  return {
    changes: [{ from, to, insert: `${open}}\n  \\medskip\n  ${code}\n\\end{table}` }],
    cursor: from + open.length,
  };
}
