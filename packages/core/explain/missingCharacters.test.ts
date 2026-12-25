/**
 * Tests finding the characters that are missing in the PDF. The samples in
 * packages/core/diagnostics test the same with real logs.
 */

import { describe, expect, it } from 'vitest';
import type { LogEntry } from '../diagnostics/latexLog.ts';
import { explainMissingCharacters } from './missingCharacters.ts';

const doc = (body: string, settings = '') =>
  `\\documentclass{article}\n${settings}\\begin{document}\n${body}\n\\end{document}\n`;

/** What the log says about a character. */
const entry = (char: string, font = '[lmroman10-regular]:mapping=tex-text;'): LogEntry => {
  const code = char.codePointAt(0)!.toString(16).toUpperCase();
  const message = `Missing character: There is no ${char} (U+${code}) in font ${font}`;
  return {
    severity: 'warning',
    file: null,
    fileWasClosed: false,
    line: null,
    message,
    raw: message,
    before: '',
    after: '',
    macroBefore: '',
  };
};

const explain = (text: string, ...chars: string[]) =>
  explainMissingCharacters(
    chars.map((char) => entry(char)),
    [{ file: 'main.tex', text }],
  );

describe('explainMissingCharacters', () => {
  it('gives a fix that finds the right place on the line', () => {
    // The first ≤ is a name, which must stay.
    const { diagnostics } = explain(doc('\\label{a≤}a≤b'), '≤');
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.fix).toEqual({
      label: 'Replace with $\\leq$',
      line: 3,
      find: '}a≤',
      replace: '}a$\\leq$',
    });
  });

  it('counts the lines of a file with Windows line endings', () => {
    const { diagnostics } = explain(doc('one\n\nx ≤').replaceAll('\n', '\r\n'), '≤');
    expect(diagnostics[0]).toMatchObject({ line: 5, fix: { find: '≤' } });
  });

  it('lists at most ten lines, and says how many there are', () => {
    const { diagnostics } = explain(doc(Array(30).fill('x ≤ 1').join('\n')), '≤', '≤');
    expect(diagnostics).toHaveLength(10);
    expect(diagnostics[0]!.explanation).toContain('It is on 30 lines');
  });

  it('says that ℝ needs a package, and writes it once that is there', () => {
    const without = explain(doc('In ℝ'), 'ℝ').diagnostics[0]!;
    expect(without.fix).toBeUndefined();
    expect(without.explanation).toContain('\\usepackage{amssymb}');
    const settings = '\\usepackage{amssymb}\n';
    expect(explain(doc('In ℝ', settings), 'ℝ').diagnostics[0]!.fix?.replace).toBe('$\\mathbb{R}$');
  });

  it('shows a listing only if the character is nowhere else', () => {
    const listing = '\\begin{verbatim}\n≤\n\\end{verbatim}';
    expect(explain(doc(listing), '≤').diagnostics).toMatchObject([{ line: 4 }]);
    expect(explain(doc(listing), '≤').diagnostics[0]!.fix).toBeUndefined();
    expect(explain(doc(`${listing}\n≤`), '≤').diagnostics).toMatchObject([{ line: 6 }]);
  });

  it('finds what the old fonts print as something else, which no log mentions', () => {
    const { diagnostics } = explain(doc('é 5 × 3', '\\usepackage[T1]{fontenc}\n'));
    expect(diagnostics).toMatchObject([
      { line: 4, title: 'The character `×` becomes another one in the PDF' },
    ]);
  });

  it('leaves messages without a place in the text to the rules', () => {
    const plot = entry('1', 'nullfont');
    const generated = entry('≤');
    const sources = [{ file: 'main.tex', text: doc('Text') }];
    expect(explainMissingCharacters([plot, generated], sources)).toEqual({
      diagnostics: [],
      others: [plot, generated],
    });
  });

  it('says nothing about characters that nobody can see', () => {
    expect(explain(doc('a\u200bb'), '\u200b')).toEqual({ diagnostics: [], others: [] });
  });
});
