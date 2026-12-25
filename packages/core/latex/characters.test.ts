/**
 * Tests that characters such as ≤ are written as commands exactly where that is needed.
 */

import { describe, expect, it } from 'vitest';
import { characterCode, KNOWN_CHARACTERS } from './characterTable.ts';
import {
  DEFAULT_FONTS,
  findSpecialCharacters,
  isLost,
  keepCharacters,
  keepInCode,
  keepInFormula,
  readCharacters,
  readFonts,
} from './characters.ts';
import type { TextEdit } from './visualEdits.ts';

const keep = (code: string, fonts = {}) => keepInCode(code, { ...DEFAULT_FONTS, ...fonts });

function apply(text: string, { changes }: TextEdit): string {
  return changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );
}

/** Inserts a text at the "|", and returns the new text with the cursor. */
function type(document: string, inserted: string): string {
  const at = document.indexOf('|');
  const text = document.replace('|', '');
  const edit = keepCharacters(
    text,
    { changes: [{ from: at, to: at, insert: inserted }], cursor: at + inserted.length },
    readFonts(text),
  );
  const after = apply(text, edit);
  return `${after.slice(0, edit.cursor)}|${after.slice(edit.cursor)}`;
}

describe('characterCode', () => {
  it('has a command for every character of the table', () => {
    for (const char of KNOWN_CHARACTERS) {
      const { text, math } = characterCode(char)!;
      expect(text ?? math, char).toBeDefined();
      expect(`${text ?? ''}${math ?? ''}`, char).toMatch(/^[\0-\x7f]*$/);
    }
  });

  it('writes letters with accents', () => {
    expect(characterCode('č')?.text).toBe('\\v{c}');
    expect(characterCode('í')?.text).toBe("\\'{\\i}");
    expect(characterCode('ǖ')).toBeNull();
    expect(characterCode('漢')).toBeNull();
  });
});

describe('keepInCode', () => {
  it.each([
    ['If σ ≤ 5', 'If $\\sigma$ $\\leq$ 5'],
    ['a≤b', 'a$\\leq$b'],
    // One formula for signs that belong together.
    ['σ≤ε', '$\\sigma\\leq\\varepsilon$'],
    ['$σ ≤ 5$ and $a → b$', '$\\sigma \\leq 5$ and $a \\rightarrow b$'],
    ['$σx$ and $xσ$', '$\\sigma x$ and $x\\sigma$'],
    ['\\(αβ\\) \\[α\\]', '\\(\\alpha\\beta\\) \\[\\alpha\\]'],
    ['$$a ≤ b$$ ≤', '$$a \\leq b$$ $\\leq$'],
    ['\\begin{align*}a &≤ b\\end{align*} ≤', '\\begin{align*}a &\\leq b\\end{align*} $\\leq$'],
    ['$a \\text{ if $x ≤ 1$ or σ} ≤ 2$', '$a \\text{ if $x \\leq 1$ or $\\sigma$} \\leq 2$'],
    ['$\\frac{σ}{ε}$', '$\\frac{\\sigma}{\\varepsilon}$'],
    ['\\textbf{σ} \\section{The σ}', '\\textbf{$\\sigma$} \\section{The $\\sigma$}'],
    ['$x²$ $x¹²$ $x^2³$ $90°$', '$x^2$ $x^{12}$ $x^2{}^3$ $90^\\circ$'],
    ['10⁻⁶ and 10⁻²', '10$^{-6}$ and 10$^{-2}$'],
    ['\\\\σ', '\\\\$\\sigma$'],
    ['5\\% ≤', '5\\% $\\leq$'],
    ['\\href{http://a.b/σ}{σ}', '\\href{http://a.b/σ}{$\\sigma$}'],
    ['\\hyperref[a:σ]{σ}', '\\hyperref[a:σ]{$\\sigma$}'],
    ['\\ref{a} [σ]', '\\ref{a} [$\\sigma$]'],
    ['zero\u200bwidth', 'zerowidth'],
  ])('writes %s', (code, expected) => {
    expect(keep(code)).toBe(expected);
  });

  it.each([
    // LaTeX's own font prints these in the text.
    '5 ± 2 × 3 °C, 5 µm, é ü ß ł č – — “a” → ∞ Ω',
    '% ≤ in a comment',
    '\\verb|≤| and \\lstinline{σ}',
    '\\begin{verbatim}\n≤ $σ$\n\\end{verbatim}',
    '\\begin{lstlisting}[language=C]\n≤\n\\end{lstlisting}',
    '\\url{http://a.b/σ} \\label{eq:σ} \\ref{eq:σ} \\cite{σ} \\includegraphics[width=1cm]{σ.png} \\input{σ}',
    '\\newcommand{\\less}{≤}',
    '\\qty{5}{µm}',
    '漢字 😀',
  ])('leaves %s alone', (code) => {
    expect(keep(code)).toBe(code);
  });

  it('writes everything but simple accents for the old fonts', () => {
    expect(keep('5 ± 2 °C, é č ł', { text: 'old' })).toBe(
      '5 $\\pm$ 2 \\textdegree{}C, é \\v{c} \\l{}',
    );
  });

  it('writes signs of amssymb only if the package is there', () => {
    expect(keep('x ∈ ℝ')).toBe('x $\\in$ ℝ');
    expect(keep('x ∈ ℝ', { hasSymbols: true })).toBe('x $\\in$ $\\mathbb{R}$');
  });
});

describe('readFonts', () => {
  const lost = (settings: string) => {
    const fonts = readFonts(`\\documentclass{article}\n${settings}\n\\begin{document}\n`);
    return `${isLost('≤', 'text', fonts) ? 'text ' : ''}${isLost('≤', 'math', fonts) ? 'math' : ''}`;
  };

  it.each([
    ['', 'text math'],
    ['\\usepackage[T1]{fontenc}', 'text math'],
    // The text keeps its font, so only formulas have the signs.
    ['\\usepackage{unicode-math}', 'text '],
    ['\\usepackage{fontspec}\n\\setmainfont{Arial}', 'math'],
    ['\\setmainfont{Arial}\\usepackage[T1]{fontenc}', 'math'],
    ['\\usepackage{unicode-math}\\setmainfont{Arial}', ''],
    ['\\usepackage{libertinus}', ''],
    ['\\usepackage{newunicodechar}\\newunicodechar{≤}{\\ensuremath{\\leq}}', ''],
    ['\\DeclareUnicodeCharacter{2264}{\\ensuremath{\\leq}}', ''],
    ['% \\setmainfont{Arial}', 'text math'],
  ])('%s: loses it in %s', (settings, expected) => {
    expect(lost(settings)).toBe(expected);
  });
});

describe('findSpecialCharacters', () => {
  it('says how LaTeX reads each place', () => {
    const text = 'α $β \\text{γ}$ δ % ε\n\\label{ζ}\\verb|η|\n$θ\n\nι\\end{document}κ';
    expect(findSpecialCharacters(text).map(({ char, place }) => char + place)).toEqual([
      'αtext',
      'βmath',
      'γtext',
      'δtext',
      'εhidden',
      'ζraw',
      'ηlisting',
      'θmath',
      'ιtext',
      'κhidden',
    ]);
  });
});

describe('keepCharacters', () => {
  const doc = (body: string) =>
    `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

  it.each([
    ['a |', '≤', 'a $\\leq$|'],
    ['a |b', 'σ', 'a $\\sigma$|b'],
    ['$a |b$', 'σ', '$a \\sigma |b$'],
    ['$x^2|$', '³', '$x^2{}^3|$'],
    ['\\label{|}', 'σ', '\\label{σ|}'],
    ['a|', ' ≤ 5 and $x ≥ 2$', 'a $\\leq$ 5 and $x \\geq 2$|'],
  ])('%s with %s', (body, inserted, expected) => {
    expect(type(doc(body), inserted)).toBe(doc(expected));
  });

  it('never changes what was there', () => {
    expect(type(doc('≤ | ≤'), '≥')).toBe(doc('≤ $\\geq$| ≤'));
  });

  it('loads amssymb for ℝ, if the settings are in this file', () => {
    expect(type(doc('In |'), 'ℝ')).toBe(
      doc('In $\\mathbb{R}$|').replace('\n', '\n\\usepackage{amssymb}\n'),
    );
    expect(type('In |', 'ℝ')).toBe('In ℝ|');
  });
});

describe('formulas', () => {
  it('writes and reads them', () => {
    expect(keepInFormula('σ x≤1', DEFAULT_FONTS)).toBe('\\sigma x\\leq1');
    expect(readCharacters('$\\leq$ 5 $^4$', DEFAULT_FONTS)).toBe('≤ 5 ⁴');
    // This one prints as it is, so the formula was the choice of the user.
    expect(readCharacters('$\\pm$ $x$', DEFAULT_FONTS)).toBe('$\\pm$ $x$');
  });
});
