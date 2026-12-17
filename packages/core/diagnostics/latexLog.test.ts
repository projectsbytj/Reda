/**
 * Tests for latexLog.ts: the details of the log format that the samples do not cover.
 */

import { describe, expect, it } from 'vitest';
import { parseLatexLog } from './latexLog.ts';

/** Files that exist in these tests. */
const isFile = (name: string) => ['main.tex', 'chapters/one', 'sub dir/my part'].includes(name);

describe('parseLatexLog', () => {
  it('puts lines back together that TeX cut after 79 characters', () => {
    // Recorded from Tectonic.
    const log = [
      '(main.tex',
      'LaTeX Warning: Reference `a-very-long-label-name-that-goes-on-and-on-so-that-th',
      "e-warning-line-wraps-around' on page 1 undefined on input line 3.",
      '',
    ].join('\n');
    expect(parseLatexLog(log, isFile)).toMatchObject([
      {
        line: 3,
        message:
          "Reference `a-very-long-label-name-that-goes-on-and-on-so-that-the-warning-line-wraps-around' on page 1 undefined",
      },
    ]);
  });

  it('follows files with spaces, closed files and ordinary parentheses', () => {
    const log = [
      '(main.tex (article.cls (size10.clo)) (chapters/one) (see also) (sub dir/my part',
      '! Undefined control sequence.',
      'l.4 \\oops',
      '         ',
      ') (an unfinished remark',
      '! Undefined control sequence.',
      'l.9 \\again',
      '          ',
    ].join('\n');
    expect(parseLatexLog(log, isFile).map(({ file }) => file)).toEqual([
      'sub dir/my part',
      'main.tex',
    ]);
  });

  it('names the package file when the error is inside a package', () => {
    const log = '(main.tex (tikz.sty\n! Undefined control sequence.\nl.4 \\oops\n    \n';
    expect(parseLatexLog(log, isFile)[0]?.file).toBe('tikz.sty');
  });

  it('joins package warnings that continue on more lines', () => {
    const log = [
      '(main.tex',
      'Package hyperref Warning: Token not allowed in a PDF string (Unicode):',
      "(hyperref)                removing `math shift' on input line 12.",
      '',
    ].join('\n');
    expect(parseLatexLog(log, isFile)).toMatchObject([
      {
        line: 12,
        message: "Token not allowed in a PDF string (Unicode): removing `math shift'",
      },
    ]);
  });

  it('is not confused by parentheses in the text quoted after a bad box', () => {
    const log = [
      '(main.tex (chapters/one',
      'Overfull \\hbox (12.3pt too wide) in paragraph at lines 7--8',
      '[]\\TU/lmr/m/n/10 a) b) c)',
      ' []',
      '',
      'LaTeX Warning: Something odd on input line 9.',
      '',
    ].join('\n');
    expect(parseLatexLog(log, isFile).map(({ file }) => file)).toEqual([
      'chapters/one',
      'chapters/one',
    ]);
  });

  it('skips repeats and final summaries', () => {
    const warning = 'LaTeX Warning: Something odd on input line 9.\n\n';
    const log = `(main.tex\n${warning}${warning}LaTeX Warning: There were undefined references.\n\n`;
    expect(parseLatexLog(log, isFile)).toHaveLength(1);
  });

  it('also reads Windows line endings', () => {
    const log = "(main.tex\r\n! Too many }'s.\r\nl.4 a}\r\n      b\r\n";
    expect(parseLatexLog(log, isFile)).toMatchObject([{ line: 4, before: 'a}', after: 'b' }]);
  });
});
