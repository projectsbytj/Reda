/**
 * The list of symbols: a normal table with the meaning and the unit of every symbol.
 *
 * The table is the only place where the list is. A comment above it marks it, so that Reda finds
 * it again, and names the symbols that the user has left out:
 *
 *     % Symbol list of Reda. Left out: n, \dot{m}
 *     \begin{longtable}{lp{0.6\linewidth}l}
 *
 * Everything else is read from the cells, also after somebody has changed them by hand.
 */

import type { DocumentFonts } from './characters.ts';
import { findCommands, groupEnd } from './commands.ts';
import { loadPackage, missingBreaksAfter, missingBreaksBefore } from './insertFloat.ts';
import { readPasteSettings } from './pasteFormatted.ts';
import { scanLatex, type Range } from './scanLatex.ts';
import {
  compareSymbols,
  findSymbols,
  maskHidden,
  readSymbolMacros,
  symbolsOfCell,
  type DocumentSymbol,
  type SymbolMacros,
} from './symbols.ts';
import {
  cellCode,
  hasHeading,
  NOT_COUNTED,
  plainCell,
  setBodyRows,
  setCell,
  writeCell,
  type TableNode,
} from './tableGrid.ts';
import { readUnit, unitCommands } from './units.ts';
import { activeSources, findPassages } from './versions.ts';
import { escapeText, type TextChange, type TextEdit } from './visualEdits.ts';

const MARK = /^[ \t]*(% Symbol list of Reda\.(?: Left out: (.*?))?)[ \t]*\r?$/m;
/** What a table without \begin{longtable} may have in one piece, so that a page can end there. */
const PART_LENGTH = 16;

/** The cells of one symbol, as LaTeX code. */
export interface SymbolCells {
  /** The symbol, for example "$E$". */
  symbol: string;
  meaning: string;
  unit: string;
}

/** One row of the list. */
export interface SymbolRow extends SymbolCells {
  /** The cell with the symbol, and a number if there is another one with the same. */
  id: string;
  /** The keys of the symbols in the cell; see symbols.ts. Empty if it has only words. */
  keys: string[];
  /** Its number below the heading, counted through all parts of the list. */
  index: number;
  table: TableNode;
  /** Its number in this table. */
  row: number;
}

export interface SymbolList {
  /** The comment. */
  mark: Range;
  /** The keys of the symbols that the user does not want in the list. */
  leftOut: string[];
  /** One table, or several below each other. Empty if the code is too unusual for Reda. */
  tables: TableNode[];
  headings: number;
  rows: SymbolRow[];
  /** False if the table has no column for units. */
  hasUnits: boolean;
}

/** Splits the names in the comment. A comma can also be in a subscript, which has braces. */
function readLeftOut(code: string): string[] {
  return code
    .split(/,(?![^{}]*\})/)
    .map((name) => name.trim())
    .filter(Boolean);
}

const markCode = (leftOut: readonly string[]) =>
  `% Symbol list of Reda.${leftOut.length > 0 ? ` Left out: ${leftOut.join(', ')}` : ''}`;

/** Finds the comment. */
function findMark(text: string): { range: Range; leftOut: string[] } | null {
  const match = MARK.exec(text);
  if (!match) return null;
  const from = match.index + match[0].indexOf('%');
  return {
    range: { from, to: from + match[1]!.length },
    leftOut: readLeftOut(match[2] ?? ''),
  };
}

/**
 * Reads the list of symbols of one file.
 *
 * @returns Null if it has none. Without its table, the comment alone is no list.
 */
export function readSymbolList(text: string, macros: SymbolMacros): SymbolList | null {
  const mark = findMark(text);
  if (!mark) return null;
  const list = { mark: mark.range, leftOut: mark.leftOut };
  const tables: TableNode[] = [];
  let at = mark.range.to;
  for (const node of scanLatex(text)) {
    if (node.from < at || node.kind !== 'table') continue;
    const between = text.slice(at, node.from).replace(/\\begin\s*\{center\}/, '');
    if (between.trim() !== '') break;
    tables.push(node);
    at = node.to;
    // Only a bare tabular is split into parts.
    if (node.isLong || node.isFloat) break;
  }
  const [first] = tables;
  if (!first) {
    const next = text.slice(at).replace(/^(?:\s|%.*|\\begin\s*\{center\})+/, '');
    const isTable = /^(?:\\addtocounter\s*\{table\}\{-1\}\s*)?\\begin\s*\{(?:long|x|sideways)?tab/;
    return isTable.test(next)
      ? { ...list, tables: [], headings: 0, rows: [], hasUnits: true }
      : null;
  }

  const keysOf = (symbol: string) => symbolsOfCell(symbol, macros);
  const title = cellCode(text, first.grid, 0, 0);
  const isTitle =
    hasHeading(first.grid) ||
    (first.grid.rows.length > 1 && title !== '' && keysOf(title).length === 0);
  const headings = isTitle ? 1 : 0;
  const counts = new Map<string, number>();
  const rows = tables
    .flatMap((table) => table.grid.rows.map((_, row) => ({ table, row })))
    .slice(headings)
    .map(({ table, row }, index): SymbolRow => {
      const [symbol, meaning, unit] = [0, 1, 2].map((column) =>
        cellCode(text, table.grid, row, column),
      ) as [string, string, string];
      const count = (counts.get(symbol) ?? 0) + 1;
      counts.set(symbol, count);
      const id = count === 1 ? symbol : `${symbol} ${count}`;
      return { id, symbol, meaning, unit, keys: keysOf(symbol), index, table, row };
    });
  return { ...list, tables, headings, rows, hasUnits: first.grid.columns.length > 2 };
}

/** A row as the panel shows it. */
export interface ListedSymbol {
  row: SymbolRow;
  /** Where the document uses it first; null if it does not use it anymore. */
  use: DocumentSymbol | null;
  /** True if no equation has it anymore. A row with only words says nothing about that. */
  isGone: boolean;
}

/** Everything about the symbols of a document. */
export interface SymbolOverview {
  /** The list and the file where it is; null without one. */
  list: (SymbolList & { file: string }) | null;
  listed: ListedSymbol[];
  /** Symbols of the equations that are neither in the list nor left out. */
  missing: DocumentSymbol[];
  /** What the entries of the package nomencl say, by the key of the symbol. */
  known: ReadonlyMap<string, SymbolCells>;
  macros: SymbolMacros;
}

/** The files of a document with their text of now. */
export type Sources = readonly { file: string; text: string }[];

/** Compares the equations of the shown version with the list. */
export function describeSymbols(sources: Sources, rootFile: string): SymbolOverview {
  const active = activeSources(sources, rootFile);
  const macros = readSymbolMacros(sources.map(({ text }) => text));
  let list: SymbolOverview['list'] = null;
  for (const [index, { file, text }] of sources.entries()) {
    if (!text.includes('% Symbol list of Reda.')) continue;
    const found = readSymbolList(text, macros);
    // Another version of the document can have a list of its own.
    if (!found || active[index]!.text[found.mark.from] !== '%') continue;
    list = { ...found, file };
    break;
  }
  const end = list && tableEnd(sources, list);
  const own = list && { file: list.file, ranges: [{ from: list.mark.from, to: end! }] };
  const symbols = findSymbols(active, macros, own);
  const byKey = new Map(symbols.map((symbol) => [symbol.key, symbol]));
  const listed = (list?.rows ?? [])
    .filter(({ symbol, meaning, unit }) => symbol || meaning || unit)
    .map((row): ListedSymbol => {
      const use = row.keys.map((key) => byKey.get(key)).find(Boolean) ?? null;
      return { row, use, isGone: use === null && row.keys.length > 0 };
    });
  const taken = new Set([...listed.flatMap(({ row }) => row.keys), ...(list?.leftOut ?? [])]);
  const missing = symbols
    .filter(({ key, isMinor }) => !isMinor && !taken.has(key))
    .sort((a, b) => compareSymbols(a.key, b.key));
  return { list, listed, missing, known: readNomenclature(sources, macros), macros };
}

/** Where the table ends, also if Reda cannot read it. */
function tableEnd(sources: Sources, { file, tables, mark }: SymbolList & { file: string }): number {
  const last = tables.at(-1);
  if (last) return last.to;
  const { text } = sources.find((source) => source.file === file)!;
  const chip = scanLatex(text).find(
    ({ kind, from, to }) =>
      kind === 'chip' && from >= mark.to && text.startsWith('\\begin', from) && to > from,
  );
  return chip?.to ?? mark.to;
}

/** Reads \nomenclature{$E$}{Young's modulus \nomunit{Pa}} of the package nomencl. */
function readNomenclature(sources: Sources, macros: SymbolMacros): Map<string, SymbolCells> {
  const known = new Map<string, SymbolCells>();
  for (const { text } of sources) {
    for (const { args } of findCommands(text, /^nomenclature$/)) {
      const [symbol = '', written = ''] = args.map(({ from, to }) =>
        text.slice(from, to).replace(/\s+/g, ' ').trim(),
      );
      const [key] = symbolsOfCell(symbol, macros);
      if (!key || known.has(key)) continue;
      const unit = findCommands(written, /^nomunit$/)[0];
      const range = unit?.args[0];
      known.set(key, {
        symbol,
        meaning: (unit ? written.slice(0, unit.from) + written.slice(unit.to) : written).trim(),
        unit: range ? written.slice(range.from, range.to).trim() : '',
      });
    }
  }
  return known;
}

/** The row for a symbol of the equations. */
export function cellsOf(
  { code, key }: Pick<DocumentSymbol, 'code' | 'key'>,
  known: SymbolOverview['known'],
): SymbolCells {
  return known.get(key) ?? { symbol: `$${code}$`, meaning: '', unit: '' };
}

/** What the panel changes in the list. */
export type SymbolChange =
  | { kind: 'set'; id: string; meaning?: string; unit?: string }
  /** Also takes back that a symbol was left out. */
  | { kind: 'add'; rows: readonly SymbolCells[] }
  /** Removes the row, and remembers its symbols as left out if the equations still have them. */
  | { kind: 'remove'; id: string; isLeftOut: boolean }
  /** For a symbol that is not in the list. */
  | { kind: 'leave-out'; key: string };

/**
 * Changes the list and leaves everything else in the file as it is.
 *
 * @returns Null if the list or the row is not there anymore, or if nothing changes.
 */
export function changeSymbolList(
  text: string,
  change: SymbolChange,
  macros: SymbolMacros,
): TextEdit | null {
  const list = readSymbolList(text, macros);
  if (!list) return null;
  if (change.kind === 'leave-out') return { changes: markChanges(list, [change.key], []) };
  const { rows, tables, headings } = list;
  if (tables.length === 0) return null;
  if (change.kind === 'set') {
    const row = rows.find(({ id }) => id === change.id);
    if (!row) return null;
    const changes = ([change.meaning, change.unit] as const).flatMap((code, index) =>
      code === undefined ? [] : (setCell(text, row.table, row.row, index + 1, code)?.changes ?? []),
    );
    // The heading is written twice in a long table, but a row below it only once.
    return changes.length > 0 ? { changes: changes.sort((a, b) => a.from - b.from) } : null;
  }

  const isEmpty = ({ symbol, meaning, unit }: SymbolCells) => !symbol && !meaning && !unit;
  const kept = rows.filter((row) => !isEmpty(row));
  if (change.kind === 'remove') {
    const removed = kept.find(({ id }) => id === change.id);
    if (!removed) return null;
    const left = kept.filter((row) => row !== removed).map(({ index }) => index);
    const { changes } = setBodyRows(text, tables, headings, left, PART_LENGTH);
    return {
      changes: [...markChanges(list, change.isLeftOut ? removed.keys : [], []), ...changes],
    };
  }

  const order: { key: string | undefined; row: number | string[] }[] = kept.map((row) => ({
    key: row.keys[0],
    row: row.index,
  }));
  const added: string[] = [];
  for (const { symbol, meaning, unit } of change.rows) {
    const [key] = symbolsOfCell(symbol, macros);
    if (key) added.push(key);
    const cells = [symbol, meaning, unit].slice(0, tables[0]!.grid.columns.length);
    // Before the first symbol that comes later. In a list with an order of its own, this is
    // still a sensible place, and the rows of the user stay where they are.
    const later = key
      ? order.findIndex((other) => other.key && compareSymbols(other.key, key) > 0)
      : -1;
    order.splice(later === -1 ? order.length : later, 0, { key, row: cells });
  }
  if (change.rows.length === 0) return null;
  const { changes } = setBodyRows(
    text,
    tables,
    headings,
    order.map(({ row }) => row),
    PART_LENGTH,
  );
  return { changes: [...markChanges(list, [], added), ...changes] };
}

/** Writes the comment again, if other symbols are left out now. */
function markChanges(
  { mark, leftOut }: SymbolList,
  more: readonly string[],
  fewer: readonly string[],
): TextChange[] {
  const names = [...new Set([...leftOut, ...more])].filter((key) => !fewer.includes(key));
  const isSame = names.length === leftOut.length && names.every((key) => leftOut.includes(key));
  return isSame ? [] : [{ ...mark, insert: markCode(names) }];
}

/** A new list, and the file where it goes. */
export interface NewSymbolList {
  file: string;
  edit: TextEdit;
}

/**
 * Writes a list with all symbols of the equations.
 *
 * @returns Null if the document has no \begin{document}.
 */
export function createSymbolList(sources: Sources, rootFile: string): NewSymbolList | null {
  const { missing, known } = describeSymbols(sources, rootFile);
  const place = findPlace(sources, rootFile);
  if (!place) return null;
  const { file, at } = place;
  const { text } = sources.find((source) => source.file === file)!;
  // Of a list whose table was deleted. What was left out then is not wanted now either.
  const old = findMark(text);
  const leftOut = old?.leftOut ?? [];
  const cells = missing
    .filter(({ key }) => !leftOut.includes(key))
    .map((symbol) => ({ key: symbol.key, cells: cellsOf(symbol, known) }));
  const used = new Set(missing.map(({ key }) => key));
  for (const [key, entry] of known) if (!used.has(key)) cells.push({ key, cells: entry });
  cells.sort((a, b) => compareSymbols(a.key, b.key));

  const { packages, topLevel, isTwoColumn } = readPasteSettings(sources.map((s) => s.text));
  const hasSettings = /\\documentclass/.test(maskHidden(text));
  const loads: TextChange[] = [];
  /** Loads a package, if that is possible in this file. */
  const usePackage = (name: string) => {
    if (packages.has(name)) return true;
    const load = hasSettings ? loadPackage(text.slice(0, at), name) : null;
    if (load) loads.push(load);
    return load !== null;
  };
  const isLong = !isTwoColumn && usePackage('longtable');
  const rules = usePackage('booktabs')
    ? ['\\toprule', '\\midrule', '\\bottomrule']
    : ['\\hline', '\\hline', '\\hline'];
  const [top, below, bottom] = rules as [string, string, string];
  const head = [top, 'Symbol & Meaning & Unit \\\\', below];
  const rows = (cells.length > 0 ? cells.map((entry) => entry.cells) : [NO_CELLS]).map(
    ({ symbol, meaning, unit }) => `${symbol} & ${meaning} & ${unit} \\\\`.trimStart(),
  );
  const environment = (name: string, spec: string, lines: readonly string[]) => [
    `\\begin{${name}}{${spec}}`,
    ...lines.map((line) => `  ${line}`),
    `\\end{${name}}`,
  ];
  const lines: string[] = [];
  if (topLevel !== null) lines.push(`\\${topLevel === 0 ? 'chapter' : 'section'}*{Symbols}`);
  if (isLong) {
    const [begin, ...rest] = environment('longtable', 'lp{0.6\\linewidth}l', [
      ...head,
      '\\endfirsthead',
      ...head,
      '\\endhead',
      ...rows,
      bottom,
    ]);
    lines.push(markCode(leftOut), NOT_COUNTED + begin!, ...rest);
  } else {
    // LaTeX has no long tables in two columns. Between these parts, a column can end. With
    // columns of a fixed width, they look like one table.
    lines.push('\\begin{center}', `  ${markCode(leftOut)}`);
    for (let from = 0; from === 0 || from < rows.length + 1; from += PART_LENGTH) {
      // The heading is a row of the first part.
      const part = rows.slice(Math.max(0, from - 1), from + PART_LENGTH - 1);
      if (from > 0) lines.push('');
      const code = [
        ...(from === 0 ? head : []),
        ...part,
        ...(from + PART_LENGTH >= rows.length + 1 ? [bottom] : []),
      ];
      lines.push(...environment('tabular', PART_COLUMNS, code).map((line) => `  ${line}`));
    }
    lines.push('\\end{center}');
  }

  const code = lines.join('\n');
  const insert =
    '\n'.repeat(missingBreaksBefore(text.slice(0, at))) +
    code +
    '\n'.repeat(missingBreaksAfter(text.slice(at)));
  const changes = [...loads, { from: at, to: at, insert }];
  if (old) {
    const from = text.lastIndexOf('\n', old.range.from - 1) + 1;
    const lineEnd = text.indexOf('\n', old.range.to);
    changes.push({ from, to: lineEnd === -1 ? text.length : lineEnd + 1, insert: '' });
  }
  return { file, edit: { changes: changes.sort((a, b) => a.from - b.from || a.to - b.to) } };
}

const NO_CELLS: SymbolCells = { symbol: '', meaning: '', unit: '' };
const PART_COLUMNS = 'p{0.16\\linewidth}p{0.48\\linewidth}p{0.2\\linewidth}';

/** Commands that print a list at the front, which the list of symbols follows. */
const LISTS = /^(?:tableofcontents|listof[a-z]+|lstlistoflistings)$/;

/**
 * Finds the place for a new list: at the old list of nomencl, below the table of contents, or
 * before the first heading.
 */
function findPlace(sources: Sources, rootFile: string): { file: string; at: number } | null {
  const files = activeSources(sources, rootFile).map(({ file, text }) => ({
    file,
    text: maskHidden(text),
  }));
  for (const names of [/^print(?:nomenclature|nomencl)$/, LISTS]) {
    for (const { file, text } of files) {
      const last = findCommands(text, names).at(-1);
      if (last) return { file, at: endOfPart(text, last.to, passagesOf(sources, file)) };
    }
  }
  const main = files.find(({ file }) => file === rootFile);
  const start = main && /\\begin\s*\{document\}/.exec(main.text);
  if (!start) return null;
  const { text } = main;
  const body = { from: start.index + start[0].length, to: text.length };
  const passages = passagesOf(sources, rootFile);
  const headings = /^(?:part|chapter|(?:sub)*section|mainmatter)\*?$/;
  for (const { name, from, args } of findCommands(
    text,
    /^(?:part|chapter|(?:sub)*section|mainmatter|input|include|subfile)\*?$/,
    body,
  )) {
    if (/^(?:input|include|subfile)$/.test(name)) {
      const path = args[0] && text.slice(args[0].from, args[0].to).trim();
      const base = rootFile.slice(0, rootFile.lastIndexOf('/') + 1);
      const included = files.find(({ file }) =>
        [`${base}${path}`, `${base}${path}.tex`].includes(file),
      );
      // A title page in a file of its own stays in front.
      if (!included || findCommands(included.text, headings).length === 0) continue;
    }
    const around = passages.find((passage) => passage.from <= from && from < passage.to);
    return { file: rootFile, at: around?.from ?? from };
  }
  const title = findCommands(text, /^(?:maketitle|end)$/, body)
    .filter(
      ({ name, args }) =>
        name === 'maketitle' ||
        (args[0] && /^(?:abstract|titlepage)$/.test(text.slice(args[0].from, args[0].to))),
    )
    .at(-1);
  return { file: rootFile, at: title ? endOfPart(text, title.to, passages) : body.from };
}

const passagesOf = (sources: Sources, file: string) =>
  findPassages(sources.find((source) => source.file === file)?.text ?? '');

/** The end of the line after a command, outside of all groups and environments around it. */
function endOfPart(text: string, from: number, passages: readonly Range[]): number {
  let at = from;
  const open: number[] = [];
  const special = /\\(begin|end)\s*\{([^{}]*)\}|\\[\s\S]|[{}]/g;
  const start = /\\begin\s*\{document\}/.exec(text);
  special.lastIndex = start ? start.index + start[0].length : 0;
  for (let match = special.exec(text); match; match = special.exec(text)) {
    const isOpening = match[0] === '{' || match[1] === 'begin';
    const isClosing = match[0] === '}' || match[1] === 'end';
    if (match[2] === 'document') break;
    if (match.index >= at && open.length === 0) break;
    if (isOpening) {
      const end = match[0] === '{' ? groupEnd(text, special.lastIndex) : null;
      // Complete groups before the place do not matter.
      if (end !== null && end < from) special.lastIndex = end + 1;
      else open.push(match.index);
    } else if (isClosing) {
      open.pop();
      if (special.lastIndex > at && open.length === 0) at = special.lastIndex;
    }
  }
  const around = passages.find((passage) => passage.from <= at && at < passage.to);
  if (around) at = around.to;
  const lineEnd = text.indexOf('\n', at);
  const rest = text.slice(at, lineEnd === -1 ? text.length : lineEnd);
  return /\\end\s*\{document\}/.test(rest) ? at : at + rest.length;
}

/** The meaning or another cell as people write it. */
export const showCell = (code: string): string => plainCell(code) ?? code;

/** Writes a typed meaning as LaTeX. Code stays code. */
export function writeMeaning(typed: string, old: string, fonts: DocumentFonts): string {
  const isCode = (old !== '' && plainCell(old) === null) || /(?<!\\)\$[^$]+\$/.test(typed);
  return writeCell(typed, isCode, fonts);
}

/** A symbol as the user types it, for a row that is added by hand: "E", "\sigma_x" or "$E$". */
export function writeSymbol(typed: string, fonts: DocumentFonts): string {
  const formula = typed
    .trim()
    .replace(/^\$(.*)\$$/, '$1')
    .trim();
  return formula === '' ? '' : writeCell(`$${formula}$`, true, fonts);
}

/** The unit of a cell as people write it, for example "N/mm²". */
export function showUnit(code: string): string {
  const command = /^\\(?:unit|si)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}$/.exec(
    code,
  );
  if (command) {
    const unit = readUnit(command[1]!);
    if (!unit.startsWith('/')) return unit;
    // Nothing is above the line. The PDF prints "1/s" with this option, and otherwise a power.
    const single = /^\/([^\s/^²³]+)(²|³|\^(\d+))?$/.exec(unit);
    if (!single || code.includes('per-mode=symbol')) return `1${unit}`;
    const [, name, raised, power] = single;
    return `${name}^-${power ?? (raised === '²' ? '2' : raised === '³' ? '3' : '1')}`;
  }
  const plain = code
    .replace(/^\$-\$$|^--$/, '–')
    .replace(/\$\^\{?([-−]?\d+)\}?\$/g, (_all, power: string) =>
      power === '2' ? '²' : power === '3' ? '³' : `^${power}`,
    )
    .replace(/\$\\cdot\$/g, '·')
    .replace(/\\,|~/g, ' ')
    .replace(/\\%/g, '%');
  return plainCell(plain.replaceAll('%', '\\%').replaceAll('^', '\\textasciicircum{}')) === null
    ? code
    : plain;
}

/**
 * Writes a unit, for example "N/mm^2".
 *
 * @param hasUnits True if the document loads siunitx. Without it, the unit is normal text, so
 *   that no package is needed.
 */
export function writeUnitCell(typed: string, hasUnits: boolean, fonts: DocumentFonts): string {
  const unit = typed.trim();
  if (/\\[a-zA-Z]|\$/.test(unit)) return writeCell(unit, true, fonts);
  if (/^[-–—]$/.test(unit)) return '--';
  const commands = unit && hasUnits ? unitCommands(unit) : null;
  // Without this, "N/mm^2" becomes "N mm⁻²".
  if (commands) return `\\unit${unit.includes('/') ? '[per-mode=symbol]' : ''}{${commands}}`;
  const code = unit
    .replaceAll('²', '^2')
    .replaceAll('³', '^3')
    .split(/(\^\(?[-−]?\d+\)?|\s*[·⋅*]\s*|\s+)/)
    .map((part, index) => {
      if (index % 2 === 0) return escapeText(part);
      if (part.startsWith('^')) return `$^{${part.replace(/[\^()]/g, '').replace('−', '-')}}$`;
      return part.trim() === '' ? '\\,' : '$\\cdot$';
    })
    .join('');
  return writeCell(code, true, fonts);
}
