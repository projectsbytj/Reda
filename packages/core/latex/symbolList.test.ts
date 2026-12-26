import { describe, expect, it } from 'vitest';
import { DEFAULT_FONTS } from './characters.ts';
import { scanLatex } from './scanLatex.ts';
import {
  changeSymbolList,
  createSymbolList,
  describeSymbols,
  showUnit,
  writeMeaning,
  writeSymbol,
  writeUnitCell,
  type SymbolChange,
} from './symbolList.ts';
import { readSymbolMacros } from './symbols.ts';
import type { TextEdit } from './visualEdits.ts';

const document = (body: string, settings = '\n', documentClass = '\\documentclass{article}') =>
  `${documentClass}${settings}\\begin{document}\n${body}\n\\end{document}\n`;

function apply(text: string, edit: TextEdit | null): string {
  expect(edit).not.toBeNull();
  return edit!.changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );
}

/** Creates the list in a document with one file. */
function create(text: string): string {
  const created = createSymbolList([{ file: 'main.tex', text }], 'main.tex');
  return apply(text, created!.edit);
}

const overview = (text: string) => describeSymbols([{ file: 'main.tex', text }], 'main.tex');
const change = (text: string, what: SymbolChange) =>
  apply(text, changeSymbolList(text, what, readSymbolMacros([text])));
const symbolsIn = (text: string) => overview(text).listed.map(({ row }) => row.symbol);

const TEXT = document(
  '\\tableofcontents\n\n\\section{Bending}\n\\[ \\sigma_{max} = \\frac{M}{W} \\]\nwith $E$.',
);

describe('a new list', () => {
  it('goes below the table of contents, with all symbols in order', () => {
    expect(create(TEXT)).toBe(String.raw`\documentclass{article}
\usepackage{longtable}
\usepackage{booktabs}
\begin{document}
\tableofcontents

\section*{Symbols}
% Symbol list of Reda.
\addtocounter{table}{-1}\begin{longtable}{lp{0.6\linewidth}l}
  \toprule
  Symbol & Meaning & Unit \\
  \midrule
  \endfirsthead
  \toprule
  Symbol & Meaning & Unit \\
  \midrule
  \endhead
  $E$ &  &  \\
  $M$ &  &  \\
  $W$ &  &  \\
  $\sigma_{max}$ &  &  \\
  \bottomrule
\end{longtable}

\section{Bending}
\[ \sigma_{max} = \frac{M}{W} \]
with $E$.
\end{document}
`);
  });

  it('is a table for the visual view, and read again', () => {
    const text = create(TEXT);
    expect(scanLatex(text).filter(({ kind }) => kind === 'table')).toHaveLength(1);
    expect(scanLatex(text).some((n) => n.kind === 'chip' && n.label.includes('counter'))).toBe(
      false,
    );
    const { list, listed, missing } = overview(text);
    expect(list).toMatchObject({ file: 'main.tex', headings: 1, leftOut: [], hasUnits: true });
    expect(listed.map(({ row, use }) => [row.symbol, use?.key])).toEqual([
      ['$E$', 'E'],
      ['$M$', 'M'],
      ['$W$', 'W'],
      ['$\\sigma_{max}$', '\\sigma_{max}'],
    ]);
    expect(missing).toEqual([]);
  });

  it.each([
    [
      'before the first heading',
      '\\maketitle\n\\begin{abstract}\n$a$\n\\end{abstract}\n\n\\section{A}',
      '\\end{abstract}\n\n\\section*{Symbols}',
    ],
    [
      'below the title without headings',
      '\\maketitle\nText $a$.',
      '\\maketitle\n\n\\section*{Symbols}',
    ],
    ['at the start of a short text', 'Text $a$.', '\\begin{document}\n\n\\section*{Symbols}'],
    [
      'outside of a group around the table of contents',
      '{\\small\n\\tableofcontents % all\n}\n\\begin{spacing}{1}\n\\listoffigures\n\\end{spacing} % end\n$a$',
      '\\end{spacing} % end\n\n\\section*{Symbols}',
    ],
    [
      'and not into a comment',
      '% \\tableofcontents\n$a$ \\section{A}',
      '$a$ \n\n\\section*{Symbols}',
    ],
    [
      'at the list of nomencl',
      '\\tableofcontents\nText $a$.\n\\printnomenclature\nMore.',
      '\\printnomenclature\n\n\\section*{Symbols}',
    ],
  ])('goes %s', (_name, body, expected) => {
    expect(create(document(body))).toContain(expected);
  });

  it('is a chapter in a report, and has no heading in a letter', () => {
    const report = create(document('\\chapter{A} $a$', '\n', '\\documentclass{report}'));
    expect(report).toContain('\\chapter*{Symbols}\n% Symbol list');
    const letter = create(document('$a$', '\n', '\\documentclass{letter}'));
    expect(letter).not.toContain('*{Symbols}');
  });

  it('has several short tables in two columns', () => {
    const letters = [...'abcdefghklmnopqrstuvwxyz'].map((letter) => `$${letter}$`).join(' ');
    const text = create(
      document(`\\section{A}${letters}`, '\n', '\\documentclass[twocolumn]{article}'),
    );
    expect(text).not.toContain('longtable');
    expect(text.match(/\\begin\{tabular\}/g)).toHaveLength(2);
    expect(text.match(/Meaning/g)).toHaveLength(1);
    expect(text).toContain('\\end{tabular}\n\n  \\begin{tabular}');
    expect(symbolsIn(text)).toHaveLength(24);

    // One more row in the first part moves the others along.
    const more = change(text, { kind: 'add', rows: [{ symbol: '$A$', meaning: '', unit: '' }] });
    expect(symbolsIn(more)[0]).toBe('$A$');
    expect(symbolsIn(more)).toHaveLength(25);
    expect(more.match(/\\begin\{tabular\}/g)).toHaveLength(2);
    expect(more.match(/rule$/gm)).toHaveLength(3);
    // With few symbols, one table is enough.
    const few = symbolsIn(more)
      .slice(3)
      .reduce((result, id) => change(result, { kind: 'remove', id, isLeftOut: true }), more);
    expect(few.match(/\\begin\{tabular\}/g)).toHaveLength(1);
    expect(symbolsIn(few)).toEqual(['$A$', '$a$', '$b$']);
  });

  it('needs no package in a file without settings', () => {
    const sources = [
      { file: 'main.tex', text: document('\\input{front}\n\\input{part}') },
      { file: 'front.tex', text: '\\tableofcontents\n' },
      { file: 'part.tex', text: '\\section{A} $a$\n' },
    ];
    const { file, edit } = createSymbolList(sources, 'main.tex')!;
    expect(file).toBe('front.tex');
    const text = apply(sources[1]!.text, edit);
    expect(text).toContain('\\hline');
    expect(text).not.toMatch(/usepackage|rule|longtable/);
    const after = sources.map((s) => (s.file === file ? { file, text } : s));
    expect(describeSymbols(after, 'main.tex')).toMatchObject({ list: { file }, missing: [] });
    // Without a table of contents, it goes into the main document, before the first chapter.
    const main = sources.with(1, { file: 'front.tex', text: 'A title page.' });
    const second = createSymbolList(main, 'main.tex')!;
    expect(second.file).toBe('main.tex');
    expect(apply(main[0]!.text, second.edit)).toContain('\\input{front}\n\n\\section*{Symbols}');
  });

  it('takes over the entries of nomencl', () => {
    const text = create(
      document(
        "$E$ and $n$ \\nomenclature[a]{$E$}{Young's modulus\\nomunit{Pa}}\\nomenclature{$\\nu$}{Poisson ratio}",
      ),
    );
    expect(text).toContain("  $E$ & Young's modulus & Pa \\\\\n  $n$ &  &  \\\\\n");
    expect(text).toContain('  $\\nu$ & Poisson ratio &  \\\\\n');
  });

  it('has an empty row without symbols, which the first symbol fills', () => {
    const text = create(document('Text.'));
    expect(overview(text).listed).toEqual([]);
    const more = change(text, { kind: 'add', rows: [{ symbol: '$a$', meaning: 'b', unit: '' }] });
    expect(more).toContain('\\endhead\n  $a$ & b &  \\\\\n  \\bottomrule');
  });

  it('is only made where a document starts', () => {
    expect(createSymbolList([{ file: 'a.tex', text: 'Text $a$' }], 'a.tex')).toBeNull();
  });
});

describe('changing the list', () => {
  const start = create(TEXT);

  it('writes only the cell', () => {
    const text = change(start, { kind: 'set', id: '$M$', meaning: 'Moment', unit: 'N\\,m' });
    expect(text).toBe(start.replace('$M$ &  &  ', '$M$ & Moment & N\\,m '));
    const row = overview(text).listed[1]!.row;
    expect(row).toMatchObject({ meaning: 'Moment', unit: 'N\\,m' });
  });

  it('remembers what is left out, and takes it back', () => {
    const without = change(start, { kind: 'remove', id: '$M$', isLeftOut: true });
    expect(without).toContain('% Symbol list of Reda. Left out: M\n');
    expect(symbolsIn(without)).toEqual(['$E$', '$W$', '$\\sigma_{max}$']);
    expect(overview(without)).toMatchObject({ missing: [], list: { leftOut: ['M'] } });
    const again = change(without, {
      kind: 'add',
      rows: [{ symbol: '$M$', meaning: '', unit: '' }],
    });
    expect(again).toBe(start);
    // Also with a comma in the name.
    const more = change(without, { kind: 'leave-out', key: 'c_{p,1}' });
    expect(overview(more).list!.leftOut).toEqual(['M', 'c_{p,1}']);
  });

  it('keeps changes by hand, and says what is new or gone', () => {
    const edited = start
      .replaceAll('Symbol & Meaning', 'Zeichen & Bedeutung')
      .replace('  $E$ &  &  \\\\\n', '')
      .replace('  $W$ &  &', '  $F_x$, $F_y$ & \\textbf{Forces} &')
      .replace('  $\\sigma_{max}$ &  &', '  \\addlinespace\n  Re & Reynolds number &');
    const { listed, missing } = overview(edited);
    expect(listed.map(({ row, isGone }) => [row.symbol, isGone])).toEqual([
      ['$M$', false],
      ['$F_x$, $F_y$', true],
      ['Re', false],
    ]);
    expect(missing.map(({ key }) => key)).toEqual(['E', 'W', '\\sigma_{max}']);
    const added = change(edited, {
      kind: 'add',
      rows: [{ symbol: '$W$', meaning: 'Section modulus', unit: '' }],
    });
    expect(added).toContain('  $M$ &  &  \\\\\n  $F_x$, $F_y$ & \\textbf{Forces} &');
    expect(added).toContain(
      '\\addlinespace\n  Re & Reynolds number &  \\\\\n  $W$ & Section modulus &  \\\\\n',
    );
  });

  it('works with a grid of lines, and with a table of two columns', () => {
    const grid = document(String.raw`$a$ $b$ $c$
% Symbol list of Reda.
\begin{tabular}{|l|l|}
  \hline
  Symbol & Meaning \\
  \hline
  $a$ & A \\
  \hline
  $c$ & C \\
  \hline
\end{tabular}`);
    const text = change(grid, { kind: 'add', rows: [{ symbol: '$b$', meaning: 'B', unit: 'm' }] });
    expect(text).toContain('$a$ & A \\\\\n  \\hline\n  $b$ & B \\\\\n  \\hline\n  $c$ & C');
    expect(overview(text).list!.hasUnits).toBe(false);
  });

  it('leaves a table alone that it cannot read', () => {
    const odd = start.replace('$M$ &  &', '\\multicolumn{2}{l}{$M$} &');
    expect(overview(odd).list).toMatchObject({ tables: [] });
    const rows = [{ symbol: '$x$', meaning: '', unit: '' }];
    expect(changeSymbolList(odd, { kind: 'add', rows }, new Map())).toBeNull();
    // Its own symbols are not uses of the document.
    const gone = odd.replace('\\[ \\sigma_{max} = \\frac{M}{W} \\]', '');
    expect(overview(gone).missing.map(({ key }) => key)).toEqual(['E']);
  });

  it('is gone with its table, but knows what was left out', () => {
    const without = change(start, { kind: 'remove', id: '$M$', isLeftOut: true });
    const deleted = without.replace(/\\addtocounter[\s\S]*?\\end\{longtable\}\n/, '');
    expect(overview(deleted).list).toBeNull();
    const again = create(deleted);
    expect(again.match(/% Symbol list/g)).toHaveLength(1);
    expect(symbolsIn(again)).not.toContain('$M$');
  });

  it('counts only the shown version', () => {
    const versions = (current: string) => `
% Versions of this document: Full, Short
\\newcommand{\\docversion}{${current}}
\\ExplSyntaxOff
`;
    const body = '\\section{A}$a$ \\onlyin{Full}{$b$}';
    const text = create(document(body, versions('Full')));
    expect(symbolsIn(text)).toEqual(['$a$', '$b$']);
    const short = text.replace('{\\docversion}{Full}', '{\\docversion}{Short}');
    expect(overview(short).listed.map(({ isGone }) => isGone)).toEqual([false, true]);
  });
});

describe('cells', () => {
  it.each([
    [
      'N/mm^2',
      '\\unit[per-mode=symbol]{\\newton\\per\\milli\\metre\\squared}',
      'N/mm$^{2}$',
      'N/mm²',
    ],
    ['N m', '\\unit{\\newton\\metre}', 'N\\,m', 'N m'],
    ['N·m', '\\unit{\\newton\\metre}', 'N$\\cdot$m', null],
    ['%', '\\unit{\\percent}', '\\%', '%'],
    ['1/s', '\\unit[per-mode=symbol]{\\per\\second}', '1/s', '1/s'],
    ['m^-1', '\\unit{\\per\\metre}', 'm$^{-1}$', 'm^-1'],
    ['s^-2', '\\unit{\\per\\second\\squared}', 's$^{-2}$', 's^-2'],
    ['-', '--', '--', '–'],
    ['', '', '', ''],
    ['°', '\\unit{\\degree}', '°', '°'],
  ])('writes the unit "%s"', (typed, withPackage, without, shown) => {
    expect(writeUnitCell(typed, true, DEFAULT_FONTS)).toBe(withPackage);
    expect(writeUnitCell(typed, false, DEFAULT_FONTS)).toBe(without);
    if (shown === null) return;
    expect(showUnit(withPackage)).toBe(shown);
    expect(showUnit(without)).toBe(shown);
  });

  it('keeps LaTeX, and makes signs printable', () => {
    expect(writeUnitCell('Ω', false, { ...DEFAULT_FONTS, text: 'old' })).toBe('$\\Omega$');
    expect(writeUnitCell('\\si{\\newton}', true, DEFAULT_FONTS)).toBe('\\si{\\newton}');
    expect(writeMeaning('50% load & more', '', DEFAULT_FONTS)).toBe('50\\% load \\& more');
    expect(writeMeaning('speed at $x$', '', DEFAULT_FONTS)).toBe('speed at $x$');
    expect(writeSymbol('\\sigma_x', DEFAULT_FONTS)).toBe('$\\sigma_x$');
    expect(writeSymbol(' $E$ ', DEFAULT_FONTS)).toBe('$E$');
    expect(writeSymbol('α', DEFAULT_FONTS)).toBe('$\\alpha$');
  });
});
