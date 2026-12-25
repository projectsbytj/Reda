/**
 * Tests which formulas of a web page go into the document.
 */

import { describe, expect, it } from 'vitest';
import { readFormula } from './pastedMath.ts';

describe('readFormula', () => {
  it.each([
    ['a simple one', 'E = mc^2', 'E = mc^2', []],
    ['one of Wikipedia', '{\\displaystyle a\\leq b}', 'a\\leq b', []],
    ['signs of a package', 'x\\in\\mathbb{R}', 'x\\in\\mathbb{R}', ['amssymb']],
    ['a matrix', '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', null, ['amsmath']],
    ['an array', '\\begin{array}{cc}a&b\\end{array}', null, []],
    [
      'an environment for lines of their own',
      '\\begin{align*}\n a &= b\n\\end{align*}',
      '\\begin{aligned} a &= b \\end{aligned}',
      ['amsmath'],
    ],
    ['escaped signs', '50\\%\\,\\{x\\}', null, []],
  ])('accepts %s', (_, source, code, packages) => {
    expect(readFormula(source)).toEqual({ code: code ?? source, packages });
  });

  it.each([
    ['a command that reads a file', '\\input{/etc/passwd}'],
    ['a command that runs a program', '\\immediate\\write18{ls}'],
    ['a definition', '\\def\\frac{x}'],
    ['a new category for a letter', '\\catcode`\\%=12'],
    ['the end of the formula', 'x\\) text \\(y'],
    ['the end of the formula in the old form', 'x$ text $y'],
    ['a comment', 'x % y'],
    ['a brace too much', 'x} \\frac{a}{b'],
    ['a missing brace', '\\frac{a}{b'],
    ['another environment', '\\begin{verbatim}x\\end{verbatim}'],
    ['an environment without its end', '\\begin{pmatrix}a'],
    ['a line break outside an environment', 'a \\\\ b'],
    ['a bracket without the other one', '\\left( a'],
    ['a backslash at the end', 'a \\'],
    ['an exponent without its number', 'a^'],
    ['nothing', '  '],
  ])('refuses %s', (_, source) => {
    expect(readFormula(source)).toBeNull();
  });
});
