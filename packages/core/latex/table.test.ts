/**
 * Tests which LaTeX a copied spreadsheet range becomes.
 */

import { describe, expect, it } from 'vitest';
import { scanLatex } from './scanLatex.ts';
import { insertTable, parseCells } from './table.ts';

describe('parseCells', () => {
  it.each([
    [
      'Excel, with a line break at the end',
      'a\tb\r\n1\t2\r\n',
      [
        ['a', 'b'],
        ['1', '2'],
      ],
    ],
    [
      'Google Sheets, without one',
      'a\tb\n1\t2',
      [
        ['a', 'b'],
        ['1', '2'],
      ],
    ],
    [
      'empty cells',
      'a\t\tc\n\t2\t',
      [
        ['a', '', 'c'],
        ['', '2', ''],
      ],
    ],
    [
      'empty edges',
      '\t\t\t\n\ta\tb\t\n\t\t\t\n\t1\t2\t\n\t\t\t\n',
      [
        ['a', 'b'],
        ['', ''],
        ['1', '2'],
      ],
    ],
    [
      'rows of different length',
      'a\tb\tc\n1',
      [
        ['a', 'b', 'c'],
        ['1', '', ''],
      ],
    ],
    ['a line break in a cell', '"Load\n(kN)"\tb', [['Load (kN)', 'b']]],
    ['doubled quotes', '"say ""hi""\nnow"\tb', [['say "hi" now', 'b']]],
    ['quotes that are only characters', '5" pipe\t"a" b\t"', [['5" pipe', '"a" b', '"']]],
  ])('%s', (_name, copied, expected) => {
    expect(parseCells(copied)).toEqual(expected);
  });

  it.each([
    ['a single cell', 'a'],
    ['one column', 'a\nb\n'],
    ['one column with empty ones', 'a\t\nb\t\n'],
    ['nothing', '\t\t\n\t\t'],
    ['no text', ''],
  ])('is not a table: %s', (_name, copied) => {
    expect(parseCells(copied)).toBeNull();
  });

  it('reads many rows quickly', () => {
    const rows = Array.from({ length: 50_000 }, (_, index) => `${index}\t"x\t${index}`);
    const start = performance.now();
    expect(parseCells(rows.join('\n'))).toHaveLength(50_000);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

/** Inserts cells into a text and returns the result, with "|" for the cursor. */
function insert(copied: string, text = ''): string {
  const range = { from: text.length, to: text.length };
  const edit = insertTable(text, scanLatex(text), range, parseCells(copied)!)!;
  let result = text;
  for (const { from, to, insert } of edit.changes.toReversed()) {
    result = result.slice(0, from) + insert + result.slice(to);
  }
  return `${result.slice(0, edit.cursor)}|${result.slice(edit.cursor)}`;
}

/** The column letters and the rows of the table. */
function table(copied: string): string[] {
  const lines = insert(copied)
    .split('\n')
    .map((line) => line.trim());
  const letters = /\{tabular\}\{(\w+)\}/.exec(lines.join('\n'))![1]!;
  return [letters, ...lines.slice(lines.indexOf('\\toprule') + 1, lines.indexOf('\\bottomrule'))];
}

describe('insertTable', () => {
  it('writes a complete table', () => {
    expect(insert('Beam\tLoad (kN)\nA\t12.5\nB\t-3\n')).toBe(
      [
        '\\begin{table}[htbp]',
        '  \\centering',
        '  \\caption{|}',
        '  \\label{tab:table-1}',
        '  \\medskip',
        '  \\begin{tabular}{lr}',
        '    \\toprule',
        '    Beam & Load (kN) \\\\',
        '    \\midrule',
        '    A & 12.5 \\\\',
        '    B & $-$3 \\\\',
        '    \\bottomrule',
        '  \\end{tabular}',
        '\\end{table}',
        '',
      ].join('\n'),
    );
  });

  it('loads booktabs and finds a free label', () => {
    const text =
      '\\documentclass{article}\n\\usepackage{mybooktabs}\n\\begin{document}\n\\label{tab:table-1}';
    const result = insert('a\tb', text);
    expect(result).toContain('{article}\n\\usepackage{booktabs}\n\\usepackage{mybooktabs}');
    expect(result).toContain('\\label{tab:table-2}');
    expect(result).toContain('\\caption{|}');
  });

  it.each([
    ['no heading above numbers', '1\t2\n3\t4', ['rr', '1 & 2 \\\\', '3 & 4 \\\\']],
    [
      'a heading with years',
      'Part\t2025\nA\t1',
      ['lr', 'Part & 2025 \\\\', '\\midrule', 'A & 1 \\\\'],
    ],
    ['a single row', 'a\t1', ['lr', 'a & 1 \\\\']],
    [
      'kinds of numbers',
      'a\tb\tc\td\n$1,200.50\t15 %\t1.5E-05\t−2',
      ['rrrr', 'a & b & c & d \\\\', '\\midrule', '\\$1,200.50 & 15 \\% & 1.5E-05 & $-$2 \\\\'],
    ],
    [
      'a number missing, and a column with text',
      'a\tb\n1\tn/a\n\t2',
      ['rl', 'a & b \\\\', '\\midrule', '1 & n/a \\\\', '& 2 \\\\'],
    ],
    ['special characters', 'R&D_1\t#5', ['ll', 'R\\&D\\_1 & \\#5 \\\\']],
    [
      'LaTeX in a cell',
      '$\\sigma_1$\ta \\textbf{b} & c',
      ['ll', '$\\sigma_1$ & a \\textbf{b} \\& c \\\\'],
    ],
    ['quotes', '5" pipe\tthe "big" one', ['ll', "5\" pipe & the ``big'' one \\\\"]],
    [
      'units in brackets',
      'x\ty\n[mm]\t[N]',
      ['ll', 'x & y \\\\', '\\midrule', '{[}mm] & [N] \\\\'],
    ],
  ])('%s', (_name, copied, expected) => {
    expect(table(copied)).toEqual(expected);
  });
});
