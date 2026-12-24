/** Tests plots and tables that come from a data file. */

import { describe, expect, it } from 'vitest';
import { readData } from '../data/readData.ts';
import { dataVersion, keepTable, linkComment, linkedTables, updateTable } from './linkedTable.ts';
import { insertPlot, labelToLatex, type PlotOptions } from './plot.ts';
import { scanLatex } from './scanLatex.ts';
import { insertTable } from './table.ts';
import type { TextEdit } from './visualEdits.ts';

const DOC = '\\documentclass{article}\n\\begin{document}\nText.\n\\end{document}\n';
const AT = { from: DOC.indexOf('Text'), to: DOC.indexOf('Text') };

function apply(text: string, edit: TextEdit): string {
  return edit.changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );
}

describe('insertPlot', () => {
  const plot = (csv: string, options: Partial<PlotOptions> = {}) =>
    apply(
      DOC,
      insertPlot(DOC, scanLatex(DOC), AT, readData(csv)!, {
        path: 'data/a.csv',
        x: 0,
        ys: [1],
        xLabel: 'Time (s)',
        yLabel: 'Speed_1 (m/s^2)',
        style: 'line',
        caption: '50% load',
        ...options,
      })!,
    );

  it('reads the file, with labels and a caption', () => {
    const text = plot('t,v\n1,2\n2,3');
    expect(text).toContain('\\usepackage{pgfplots}\n\\pgfplotsset{compat=1.17}\n');
    expect(text).toContain(
      'table[header=false, skip first n=1, col sep=comma, x index=0, y index=1] {data/a.csv};',
    );
    expect(text).toContain('ylabel={Speed\\_1 (m/s$^{2}$)}');
    expect(text).toContain('\\caption{50\\% load}\n  \\label{fig:plot-1}');
    expect(text).not.toContain('legend');
    expect(scanLatex(text)).toContainEqual(
      expect.objectContaining({ kind: 'chip', label: expect.stringMatching(/^Plot: /) as string }),
    );
  });

  it('adds a legend for more than one column, and reads decimal commas', () => {
    const text = plot('t;v;w\n1,5;2;3\n2;3;4', { ys: [1, 2], style: 'points' });
    expect(text).toContain('\\addlegendentry{v}');
    expect(text).toContain('\\addlegendentry{w}');
    expect(text).toContain('read comma as period');
    expect(text).toContain('only marks');
  });

  it('draws fewer points of a large file', () => {
    const rows = Array.from({ length: 10_000 }, (_, index) => `${index},${index}`);
    expect(plot(rows.join('\n'))).toContain('each nth point=5');
  });

  it('keeps formulas in labels', () => {
    expect(labelToLatex('$\\sigma$ (N/mm^-2) & x')).toBe('$\\sigma$ (N/mm$^{-2}$) \\& x');
  });
});

describe('linked tables', () => {
  const csv = 'Time,Load\n1,10\n2,20\n3,-5\n';
  const text = apply(
    DOC,
    insertTable(DOC, scanLatex(DOC), AT, readData(csv)!.cells, linkComment('data/a b.csv', csv))!,
  );
  const update = (newer: string) =>
    updateTable(text, linkedTables(text)[0]!, readData(newer)!, newer);

  it('finds the table with its file', () => {
    expect(linkedTables(text)).toMatchObject([{ path: 'data/a b.csv', version: dataVersion(csv) }]);
    expect(dataVersion(csv)).toBe(dataVersion(csv.replaceAll('\n', '\r\n')));
    expect(linkedTables(DOC)).toEqual([]);
    expect(update(csv)!.cells).toEqual([]);
  });

  it('changes single cells and keeps the heading', () => {
    const newer = 'Other,Load\n1,10\n2,21\n3,-6\n';
    const { cells, edit } = update(newer)!;
    expect(cells).toEqual([
      { row: 2, column: 'Load', before: '20', after: '21' },
      { row: 3, column: 'Load', before: '$-$5', after: '-6' },
    ]);
    const result = apply(text, edit);
    expect(result).toContain('Time & Load \\\\');
    expect(result).toContain('2 & 21 \\\\\n    3 & $-$6 \\\\\n    \\bottomrule');
    expect(linkedTables(result)[0]!.version).toBe(dataVersion(newer));
  });

  it('adds and removes rows', () => {
    const longer = apply(text, update(`${csv}4,40\n5,50\n`)!.edit);
    expect(longer).toContain('3 & $-$5 \\\\\n    4 & 40 \\\\\n    5 & 50 \\\\\n    \\bottomrule');
    const shorter = apply(text, update('Time,Load\n1,10\n')!.edit);
    expect(shorter).toContain('\\midrule\n    1 & 10 \\\\\n    \\bottomrule');
  });

  it('does not guess when the columns are different', () => {
    expect(update('a,b,c\n1,2,3\n')).toBeNull();
    const kept = apply(text, keepTable(linkedTables(text)[0]!, 'a,b,c\n1,2,3\n'));
    expect(linkedTables(kept)[0]!.version).toBe(dataVersion('a,b,c\n1,2,3\n'));
  });
});
