import { describe, expect, it } from 'vitest';
import { scanLatex } from './scanLatex.ts';
import {
  addTableCaption,
  alignColumn,
  cellCode,
  fillCells,
  hasHeading,
  insertColumn,
  insertRow,
  NOT_COUNTED,
  moveColumn,
  moveRow,
  plainCell,
  removeColumn,
  removeRow,
  setCell,
  setHeadingRow,
  setLong,
  writeCell,
  type TableNode,
} from './tableGrid.ts';
import { backspace, enter, isCode, type TextEdit } from './visualEdits.ts';

const TABLE = `\\begin{table}[htbp]
  \\centering
  \\caption{Loads}
  \\label{tab:loads}
  \\medskip
  \\begin{tabular}{lr}
    \\toprule
    Case & Load \\\\
    \\midrule
    One & 10 \\\\
    Two & 20 \\\\
    \\bottomrule
  \\end{tabular}
\\end{table}`;

const GRID = `\\begin{tabular}{|l|c|}
  \\hline
  A & B \\\\
  \\hline
  C & D \\\\
  \\hline
\\end{tabular}`;

const read = (text: string) =>
  scanLatex(text).find((node): node is TableNode => node.kind === 'table') ?? null;

function apply(text: string, edit: TextEdit | null): string {
  expect(edit).not.toBeNull();
  return edit!.changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );
}

const cells = (text: string) => {
  const { grid } = read(text)!;
  return grid.rows.map((_, row) =>
    grid.columns.map((_, column) => cellCode(text, grid, row, column)),
  );
};

/** The lines between \begin{tabular} and \end{tabular}, without the indentation. */
const lines = (text: string) => {
  const { body } = read(text)!.grid;
  return text
    .slice(body.from, body.to)
    .trim()
    .split(/\s*\n\s*/);
};

describe('a long table that is not counted', () => {
  const LONG = `${NOT_COUNTED}\\begin{longtable}{ll}\n  \\hline\n  a & b \\\\\n  \\hline\n\\end{longtable}`;

  it('has the code for that as its own part', () => {
    const nodes = scanLatex(`x\n${LONG}\n`);
    expect(nodes).toMatchObject([{ kind: 'table', from: 2, to: LONG.length + 2 }]);
    // On another line, the code can belong to something else.
    const apart = LONG.replace('\\begin', '\n\\begin');
    expect(scanLatex(apart).map(({ kind }) => kind)).toEqual(['chip', 'table']);
  });

  it('is counted when it gets a caption', () => {
    const table = read(LONG)!;
    const edit = addTableCaption(LONG, table);
    const text = apply(LONG, edit);
    expect(text).not.toContain('addtocounter');
    expect(text.slice(0, edit.cursor)).toMatch(/\\caption\{$/);
  });
});

describe('reading tables', () => {
  it('finds the cells, the caption and the heading', () => {
    const table = read(TABLE)!;
    expect(cells(TABLE)).toEqual([
      ['Case', 'Load'],
      ['One', '10'],
      ['Two', '20'],
    ]);
    expect(TABLE.slice(table.caption!.from, table.caption!.to)).toBe('Loads');
    expect(table).toMatchObject({ isFloat: true, isLong: false, isCentered: true });
    expect(table.grid.columns).toEqual(['l', 'r']);
    expect(hasHeading(table.grid)).toBe(true);
    expect(isCode(scanLatex(TABLE), TABLE.indexOf('Case'))).toBe(true);
    expect(isCode(scanLatex(TABLE), TABLE.indexOf('Loads'))).toBe(false);
  });

  it('reads a table without a table environment', () => {
    expect(cells(GRID)).toEqual([
      ['A', 'B'],
      ['C', 'D'],
    ]);
    expect(hasHeading(read(GRID)!.grid)).toBe(false);
  });

  it('keeps an "&" or a line break inside a cell', () => {
    const text = '\\begin{tabular}{lp{3cm}} a \\& b & {x & \\\\ y} \\\\[2pt] c \\end{tabular}';
    expect(cells(text)).toEqual([
      ['a \\& b', '{x & \\\\ y}'],
      ['c', ''],
    ]);
    expect(read(text)!.grid.rows[0]!.ending).toBe('\\\\[2pt]');
  });

  it.each([
    ['joined cells', TABLE.replace('Case & Load', '\\multicolumn{2}{c}{Both}')],
    ['a line over some columns', GRID.replace('\\hline\n  C', '\\cline{1-1}\n  C')],
    ['a comment', TABLE.replace('10 \\\\', '10 \\\\ % checked')],
    ['too many cells', GRID.replace('A & B', 'A & B & C')],
    ['unknown columns', GRID.replace('|l|c|', '|X|S|')],
    ['a table inside a table', GRID.replace('D', '\\begin{tabular}{l} x \\end{tabular}')],
    ['two tables beside each other', TABLE.replace('\\end{table}', `${GRID}\n\\end{table}`)],
    ['other code beside the grid', TABLE.replace('\\medskip', '\\input{x}')],
    ['text on the same line', `Text ${GRID}`],
  ])('leaves %s as code', (_, text) => {
    expect(read(text)).toBeNull();
  });
});

describe('cells', () => {
  it.each([
    ['50\\,\\%', null],
    ['50\\%', '50%'],
    ['$-$5.2', '-5.2'],
    ['{[}m]', '[m]'],
    ['5~mm', '5\u00a0mm'],
    ['$x^2$', null],
    ['\\textbf{Total}', null],
    ['a {b}', null],
    // Reda writes these as commands, so they are also shown as what they stand for.
    ['$\\sigma$ $\\leq$ 5', 'σ ≤ 5'],
    ['$\\pm$ 5', null],
    ['', ''],
  ])('shows %s as text, if it is only text', (code, plain) => {
    expect(plainCell(code)).toBe(plain);
    if (plain !== null && !code.startsWith('{')) expect(writeCell(plain, false)).toBe(code);
  });

  it('changes only one cell', () => {
    const text = apply(TABLE, setCell(TABLE, read(TABLE)!, 1, 1, writeCell('12 & 5', false)));
    expect(text).toBe(TABLE.replace('10', '12 \\& 5'));
    expect(setCell(TABLE, read(TABLE)!, 1, 1, '10')).toBeNull();
  });

  it.each(['a & & c \\\\', 'a && c', '& b & c \\\\', 'a \\\\', '&&'])(
    'writes into the empty cells of "%s"',
    (row) => {
      let text = `\\begin{tabular}{lll}\n  ${row}\n\\end{tabular}`;
      const wanted = cells(text)[0]!.map((code, index) => code || `[${index}`);
      wanted.forEach((code, column) => {
        const edit = setCell(text, read(text)!, 0, column, code);
        if (edit) text = apply(text, edit);
      });
      wanted[0] = wanted[0]!.replace('[', '{[}');
      expect(cells(text)).toEqual([wanted]);
      expect(text).not.toMatch(/&\S|\S&/);
    },
  );
});

describe('rows and columns', () => {
  it('adds rows and keeps the lines where they belong', () => {
    const table = read(TABLE)!;
    expect(lines(apply(TABLE, insertRow(TABLE, table, 3))).slice(-2)).toEqual([
      '&  \\\\',
      '\\bottomrule',
    ]);
    expect(lines(apply(TABLE, insertRow(TABLE, table, 1))).slice(1, 5)).toEqual([
      'Case & Load \\\\',
      '\\midrule',
      '&  \\\\',
      'One & 10 \\\\',
    ]);
    expect(lines(apply(TABLE, insertRow(TABLE, table, 0))).slice(0, 4)).toEqual([
      '\\toprule',
      '&  \\\\',
      '\\midrule',
      'Case & Load \\\\',
    ]);
    const grid = lines(apply(GRID, insertRow(GRID, read(GRID)!, 2)));
    expect(grid.filter((line) => line === '\\hline')).toHaveLength(4);
  });

  it('removes and moves rows', () => {
    const table = read(TABLE)!;
    expect(lines(apply(TABLE, removeRow(TABLE, table, 0)))).toEqual([
      '\\toprule',
      'One & 10 \\\\',
      '\\midrule',
      'Two & 20 \\\\',
      '\\bottomrule',
    ]);
    const last = apply(TABLE, removeRow(TABLE, table, 2));
    expect(last).toBe(TABLE.replace('    Two & 20 \\\\\n', ''));
    expect(cells(apply(TABLE, moveRow(TABLE, table, 2, 1)))[1]).toEqual(['Two', '20']);
    const single = '\\begin{tabular}{l} a \\end{tabular}';
    expect(removeRow(single, read(single)!, 0)).toBeNull();
  });

  it('adds, removes, moves and aligns columns', () => {
    const added = apply(GRID, insertColumn(GRID, read(GRID)!, 1));
    expect(added).toContain('{|l|c|c|}');
    expect(cells(added)[0]).toEqual(['A', '', 'B']);
    expect(apply(added, removeColumn(added, read(added)!, 1))).toBe(GRID);
    const moved = apply(TABLE, moveColumn(TABLE, read(TABLE)!, 0, 1));
    expect(moved).toContain('{rl}');
    expect(cells(moved)[1]).toEqual(['10', 'One']);
    expect(apply(TABLE, alignColumn(read(TABLE)!, 0, 'c'))).toBe(TABLE.replace('{lr}', '{cr}'));
  });

  it('switches the heading off and on', () => {
    const off = apply(TABLE, setHeadingRow(TABLE, read(TABLE)!, false));
    expect(off).toBe(TABLE.replace('    \\midrule\n', ''));
    expect(apply(off, setHeadingRow(off, read(off)!, true))).toBe(TABLE);
    const grid = apply(GRID, insertRow(GRID, read(GRID)!, 2));
    const heading = apply(grid, setHeadingRow(grid, read(grid)!, true));
    expect(lines(heading).filter((line) => line === '\\hline')).toHaveLength(5);
    expect(hasHeading(read(heading)!.grid)).toBe(true);
  });

  it('fills in copied cells and grows', () => {
    const text = apply(
      TABLE,
      fillCells(TABLE, read(TABLE)!, 2, 1, [
        ['5%', 'x'],
        ['-3', 'y'],
      ]),
    );
    expect(cells(text).slice(2)).toEqual([
      ['Two', '5\\%', 'x'],
      ['', '$-$3', 'y'],
    ]);
    expect(lines(text).at(-1)).toBe('\\bottomrule');
  });
});

describe('long tables', () => {
  const document = `\\documentclass{article}\n\\begin{document}\n${TABLE}\n\\end{document}`;
  const long = apply(document, setLong(document, scanLatex(document), read(document)!, true));

  it('repeat the heading on every page, and can become normal again', () => {
    expect(long).toContain('\\usepackage{longtable}');
    expect(long).toContain('\\caption{Loads}\\label{tab:loads}\\\\');
    const table = read(long)!;
    expect(table).toMatchObject({ isLong: true, isFloat: false });
    expect(cells(long)).toEqual(cells(TABLE));
    const back = apply(long, setLong(long, scanLatex(long), table, false));
    expect(back).toBe(document.replace('\n', '\n\\usepackage{longtable}\n'));
  });

  it('change both headings together', () => {
    const text = apply(long, setCell(long, read(long)!, 0, 1, 'Force'));
    expect(text.match(/Case & Force/g)).toHaveLength(2);
    expect(cells(text)[0]).toEqual(['Case', 'Force']);
    const more = apply(text, insertRow(text, read(text)!, 3));
    expect(cells(more)).toHaveLength(4);
    expect(more.match(/Case & Force/g)).toHaveLength(2);
  });

  it('are not offered in a text with two columns', () => {
    const text = document.replace('\\documentclass', '\\documentclass[twocolumn]');
    expect(setLong(text, scanLatex(text), read(text)!, true)).toBeNull();
  });
});

describe('text around tables', () => {
  it('adds a caption', () => {
    const text = apply(GRID, addTableCaption(GRID, read(GRID)!));
    expect(read(text)).toMatchObject({ isFloat: true });
    expect(cells(text)).toEqual(cells(GRID));
    const { cursor } = addTableCaption(GRID, read(GRID)!);
    expect(read(text)!.caption).toEqual({ from: cursor, to: cursor });
  });

  it('leaves the caption with Enter, and does not delete the grid with Backspace', () => {
    const nodes = scanLatex(TABLE);
    const at = TABLE.indexOf('Loads');
    expect(enter(TABLE, nodes, at).changes).toEqual([
      { from: TABLE.length, to: TABLE.length, insert: '\n\n' },
    ]);
    expect(backspace(TABLE, nodes, at)).toBeNull();
  });
});
