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
const COMPILES = new Set(['float-too-tall', 'missing-characters', 'warnings']);

/** Explains the recorded log of one sample. */
function diagnoseSample(name: string, notDownloaded: string[] = []): Diagnostic[] {
  const log = fs.readFileSync(path.join(fixtures, `${name}.log`), 'utf8');
  return diagnose(
    { success: COMPILES.has(name), log, output: '', notDownloaded },
    path.join(samples, `${name}.tex`),
  );
}

// sample, expected line, expected title, expected one-click fix, file if not the sample
const EXPECTED: [string, number, string, string?, string?][] = [
  ['command-needs-package', 4, '`\\includegraphics` needs the `graphicx` package'],
  ['double-superscript', 4, 'Two superscripts in a row'],
  ['end-without-begin', 5, '`\\end{itemize}` has no matching `\\begin{itemize}`'],
  ['error-inside-macro', 4, 'Did you mean `\\textbf`?', '\\textbf'],
  ['extra-brace', 4, 'one `}` too many'],
  ['here-needs-package', 5, '`[H]` needs the `float` package'],
  ['included-file', 2, 'Did you mean `\\emph`?', '\\emph', 'chapters/beams.tex'],
  ['missing-begin-document', 3, 'text before `\\begin{document}`'],
  ['missing-dollar', 4, '`_` and `^` only work inside math', '$F_1$'],
  ['missing-image', 5, 'The image `no-such-image.png` could not be loaded'],
  ['missing-image-no-extension', 5, 'The file `figures/no-such-image` was not found'],
  ['missing-input', 4, 'The file `chapters/nowhere.tex` was not found'],
  ['missing-item', 5, 'text before its first `\\item`'],
  ['missing-package', 3, 'The package `reda-no-such-package` was not found'],
  ['package-before-class', 2, '`\\usepackage` must come after `\\documentclass`'],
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
    const tested = [
      ...EXPECTED.map(([name]) => name),
      'float-too-tall',
      'missing-characters',
      'unknown-error',
      'warnings',
    ];
    expect(all.map((name) => path.basename(name, '.tex')).sort()).toEqual(tested.sort());
  });
});

describe('a failed compile without a usable log', () => {
  it('still reports the reason', () => {
    const [diagnostic] = diagnose(
      { success: false, log: '', output: 'error: disk is full\n', notDownloaded: [] },
      path.join(samples, 'warnings.tex'),
    );
    expect(diagnostic).toMatchObject({ severity: 'error', line: null, title: 'disk is full' });
  });
});
