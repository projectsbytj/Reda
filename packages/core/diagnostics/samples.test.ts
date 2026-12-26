/**
 * Checks every document in samples/errors against a real Tectonic log: the right message,
 * on the right line of the right file.
 *
 * The logs are recorded with "npm run capture-logs", so these tests need no compiler.
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { diagnose } from '../compileDocument.ts';
import type { Diagnostic } from './diagnostic.ts';

const samples = path.join(import.meta.dirname, '../../../samples/errors');
const fixtures = path.join(import.meta.dirname, 'fixtures');

/** The samples with only warnings: LaTeX still makes a PDF. */
const COMPILES = new Set([
  'biber-replaced',
  'code-characters',
  'float-too-tall',
  'glossary',
  'glossary-extra',
  'glossary-sorted',
  'index',
  'index-ready',
  'lists-in-comments',
  'missing-characters',
  'symbol-list',
  'warnings',
]);

/** Explains the recorded log of one sample. */
function diagnoseSample(name: string, notDownloaded: string[] = []): Diagnostic[] {
  const log = fs.readFileSync(path.join(fixtures, `${name}.log`), 'utf8');
  const printed = path.join(fixtures, `${name}.output`);
  const output = fs.existsSync(printed) ? fs.readFileSync(printed, 'utf8') : '';
  return diagnose(
    { success: COMPILES.has(name), log, output, notDownloaded },
    path.join(samples, `${name}.tex`),
  );
}

// sample, expected line, expected title, expected one-click fix, file if not the sample
const EXPECTED: [string, number, string, string?, string?][] = [
  [
    'biber-needed',
    2,
    'needs Biber, which Reda does not include',
    '\\usepackage[backend=bibtex,\n  style=ieee, % numbers in brackets\n]{biblatex}',
  ],
  ['biber-style', 2, 'style of `biblatex` only works with Biber'],
  ['class-refuses-xetex', 1, 'This template does not work in Reda'],
  ['code-language', 4, 'does not know this programming language'],
  ['code-missing', 4, 'The file `code/no-such-file.m` with program code was not found'],
  ['command-needs-package', 4, '`\\includegraphics` needs the `graphicx` package'],
  ['double-superscript', 4, 'Two superscripts in a row'],
  ['end-without-begin', 5, '`\\end{itemize}` has no matching `\\begin{itemize}`'],
  ['error-inside-macro', 4, 'Did you mean `\\textbf`?', '\\textbf'],
  ['extra-brace', 4, 'one `}` too many'],
  ['here-needs-package', 5, '`[H]` needs the `float` package'],
  ['included-file', 2, 'Did you mean `\\emph`?', '\\emph', 'chapters/beams.tex'],
  [
    'link-in-references',
    1,
    'A link in the list of references contains `_`',
    '\\documentclass{article}\n\\usepackage{url}',
  ],
  ['minted-blocked', 2, '`minted` starts other programs, which Reda blocks for safety'],
  ['missing-begin-document', 3, 'text before `\\begin{document}`'],
  ['missing-dollar', 4, '`_` and `^` only work inside math', '$F_1$'],
  [
    'missing-font',
    3,
    'The font `Reda No Such Font With a Name That Is Too Long for One Line` was not found',
    '',
  ],
  ['missing-image', 5, 'The image `no-such-image.png` could not be loaded'],
  ['missing-image-no-extension', 5, 'The file `figures/no-such-image` was not found'],
  ['missing-input', 4, 'The file `chapters/nowhere.tex` was not found'],
  ['missing-item', 5, 'text before its first `\\item`'],
  ['missing-package', 3, 'The package `reda-no-such-package` was not found'],
  ['newer-latex', 1, 'This needs a newer LaTeX', ''],
  ['package-before-class', 2, '`\\usepackage` must come after `\\documentclass`'],
  ['pdftex-letters', 2, 'This line is only for pdfLaTeX', ''],
  ['pdftex-line', 3, 'This line is only for pdfLaTeX', ''],
  ['pdftex-option', 2, 'The option `pdftex` is only for pdfLaTeX', '\\usepackage[final]{graphicx}'],
  ['stray-ampersand', 4, '`&` only works inside tables', 'Research \\&'],
  ['table-extra-column', 6, 'more cells than the table has columns'],
  ['two-errors', 4, 'Did you mean `\\textbf`?', '\\textbf'],
  ['unclosed-brace', 4, 'A `{` is never closed'],
  ['unclosed-brace-at-end', 5, 'A `{` is never closed'],
  ['unclosed-brace-heading', 4, 'A `{` is never closed'],
  ['unclosed-brace-in-chapter', 2, 'A `{` is never closed', undefined, 'chapters/unclosed.tex'],
  ['unclosed-environment', 4, 'is missing its `\\end{itemize}`'],
  ['unclosed-math', 4, 'Math is never closed'],
  ['undefined-command', 6, 'Did you mean `\\begin`?', '\\begin'],
  ['underscore-in-name', 4, '`_` only works inside math', 'load\\_'],
  ['unknown-environment', 4, 'Did you mean `itemize`?', '\\begin{itemize}'],
  ['wrong-end', 6, '`itemize` is ended with `enumerate`', '\\end{itemize}'],
];

describe('sample documents with one error', () => {
  it.each(EXPECTED)('%s: line %i', (name, line, title, replacement, file) => {
    const diagnostics = diagnoseSample(name);
    expect(diagnostics).toHaveLength(1);
    const [diagnostic] = diagnostics;
    expect(diagnostic).toMatchObject({ severity: 'error', line });
    expect(diagnostic?.title).toContain(title);
    expect(diagnostic?.explanation).toBeTruthy();
    expect(diagnostic?.fix?.replace).toBe(replacement);
    expect(diagnostic?.file).toBe(path.join(samples, file ?? `${name}.tex`));
    // A value missing from a pattern would leave a hole in the text.
    expect(`${diagnostic?.title}${diagnostic?.explanation}`).not.toMatch(/<<|line \?|undefined/);
  });
});

describe('lists that LaTeX leaves out without a warning', () => {
  it.each([
    ['glossary', 8, 'The glossary is not in the PDF', 'Let LaTeX sort the glossary'],
    ['glossary-extra', 7, 'The glossary is not in the PDF', 'Let LaTeX sort the glossary'],
    ['symbol-list', 6, 'The list of symbols is not in the PDF', undefined],
    ['index', 6, 'The index is not in the PDF', undefined],
  ])('%s: line %i', (name, line, title, button) => {
    // The package glossaries-extra prints instructions that are too wide for the page.
    const diagnostics = diagnoseSample(name).filter(({ severity }) => severity !== 'badbox');
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ severity: 'warning', line, title });
    expect(diagnostics[0]?.explanation).toBeTruthy();
    expect(diagnostics[0]?.fix?.label).toBe(button);
  });

  it.each(['glossary-sorted', 'index-ready', 'lists-in-comments'])('%s: no warning', (name) => {
    expect(diagnoseSample(name)).toEqual([]);
  });
});

describe('other samples', () => {
  it('keeps the original message when no rule fits', () => {
    const [diagnostic] = diagnoseSample('unknown-error');
    expect(diagnostic).toMatchObject({ line: 5, title: 'Something unusual happened' });
    expect(diagnostic?.explanation).toBeUndefined();
    expect(diagnostic?.raw).toContain('! Something unusual happened.');
  });

  it('lists warnings and bad boxes of a successful compile', () => {
    expect(diagnoseSample('warnings').map(({ severity, line }) => [severity, line])).toEqual([
      ['warning', 4],
      ['warning', 5],
      ['badbox', 7],
    ]);
  });

  it('does not repeat requests to run programs that Reda runs itself', () => {
    expect(diagnoseSample('biber-replaced')).toEqual([]);
  });

  it('finds the lines of characters that are missing in the PDF', () => {
    const found = diagnoseSample('missing-characters');
    expect(
      found.map(({ file, line, title, fix }) => [
        path.basename(file),
        line,
        /`(.+)`/.exec(title)?.[1],
        fix?.label,
      ]),
    ).toEqual([
      // One problem for a line, also if the character is there more than once.
      ['missing-characters.tex', 6, 'σ', 'Replace with \\sigma'],
      ['missing-characters.tex', 6, '≤', 'Replace with \\leq'],
      ['missing-characters.tex', 10, '≤', 'Replace all on this line with $\\leq$ and \\leq'],
      // The text prints an arrow, so only the one in the formula is a problem.
      ['missing-characters.tex', 6, '→', 'Replace with \\rightarrow'],
      ['symbols.tex', 3, 'ε', 'Replace with $\\varepsilon$'],
      // Reda knows no command for this one.
      ['missing-characters.tex', 15, '✪', undefined],
    ]);
    expect(found[2]!.fix).toMatchObject({
      find: '≤ 1, y ≤ 2 and $z ≤',
      replace: '$\\leq$ 1, y $\\leq$ 2 and $z \\leq',
    });
    expect(found.every(({ severity, kind }) => severity === 'warning' && kind)).toBe(true);
  });

  it('finds what LaTeX does not say about files with program code', () => {
    const found = diagnoseSample('code-characters');
    expect(found.map(({ line, title }) => [line, title])).toEqual([
      [5, 'The character `σ` of `code/beam.m` is missing in the PDF'],
      [5, 'The character `✓` of `code/beam.m` is missing in the PDF'],
      [7, 'Letters are missing in the code of `code/old.py`'],
      [2, 'Some characters of `code/beam.m` are at the wrong place in the PDF'],
    ]);
    const { fix } = found.at(-1)!;
    expect(fix).toMatchObject({ line: 2, find: '\\usepackage{listings} % program code' });
    expect(fix!.replace).toContain('SelectCharTable');
    // The settings of the user are there already.
    expect(fix!.replace).not.toContain('basicstyle');
  });

  it('explains a figure that is taller than the page', () => {
    const diagnostics = diagnoseSample('float-too-tall');
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ severity: 'warning', line: 8 });
    expect(diagnostics[0]?.title).toMatch(/^This figure or table is \d+(\.\d)? pt too tall/);
    expect(diagnostics[0]?.explanation).toBeTruthy();
  });

  it('explains a missing package differently when the computer is offline', () => {
    const [diagnostic] = diagnoseSample('missing-package', ['reda-no-such-package.sty']);
    expect(diagnostic?.title).toContain('not downloaded yet, and you are offline');
    expect(diagnostic?.line).toBe(3);
  });

  it('has an expectation for every sample', () => {
    const all = fs.readdirSync(samples).filter((name) => name.endsWith('.tex'));
    const tested = [...EXPECTED.map(([name]) => name), ...COMPILES, 'unknown-error'];
    expect(all.map((name) => path.basename(name, '.tex')).sort()).toEqual(tested.sort());
  });
});

describe('a failed compile without a usable log', () => {
  it('does not blame Biber for another file that is missing', () => {
    const output = (last: string) =>
      `note: Running TeX ...\n${last}\nerror: No such file or directory (os error 2)\n`;
    const titleOf = (text: string) =>
      diagnose(
        { success: false, log: '', output: text, notDownloaded: [] },
        path.join(samples, 'biber-needed.tex'),
      )[0]?.title;
    expect(titleOf(output('note: Running external tool biber ...'))).toContain('needs Biber');
    expect(titleOf(output('note: Writing `.build/a.log` (1 KiB)'))).toBe(
      'No such file or directory (os error 2)',
    );
    expect(
      titleOf(output('note: Running external tool biber ...\nnote: Running xdvipdfmx ...')),
    ).toBe('No such file or directory (os error 2)');
  });

  it('still reports the reason', () => {
    const [diagnostic] = diagnose(
      { success: false, log: '', output: 'error: disk is full\n', notDownloaded: [] },
      path.join(samples, 'warnings.tex'),
    );
    expect(diagnostic).toMatchObject({ severity: 'error', line: null, title: 'disk is full' });
  });
});
