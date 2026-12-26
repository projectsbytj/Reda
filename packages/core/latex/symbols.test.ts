import { describe, expect, it } from 'vitest';
import { compareSymbols, findSymbols, symbolName, symbolsOfCell } from './symbols.ts';

/** The symbols of a formula, without those that a list does not have. */
const keys = (formula: string, before = '') =>
  findSymbols([{ file: 'main.tex', text: `${before}\\begin{document}\\[${formula}\\]` }])
    .filter(({ isMinor }) => !isMinor)
    .map(({ key }) => key);

describe('what is a symbol', () => {
  it.each([
    ['E = mc^2', ['E', 'm', 'c']],
    ['F_{x} + F_x + F_{\\mathrm{x}} + F_\\text{x}', ['F_x']],
    ['\\sigma_{max} = \\sigma_\\mathrm{max}', ['\\sigma_{max}']],
    ['\\dot{m} \\neq \\dot m + m', ['\\dot{m}', 'm']],
    [
      '\\bar{x} + \\mathbf{F} + F + \\bm{\\sigma}',
      ['\\bar{x}', '\\mathbf{F}', 'F', '\\bm{\\sigma}'],
    ],
    ['\\dot{m_1} + \\hat{\\dot{x}}_2^2', ['\\dot{m_1}', '\\hat{\\dot{x}}_2']],
    ['x_1^2 + x^2_1 + x_2', ['x_1', 'x_2']],
    ['c_{\\mathrm{p}, 1} + c_{p,1}', ['c_{p,1}']],
    ['x^{n} + y^\\alpha', ['x', 'n', 'y', '\\alpha']],
    ['T_{\\alpha\\beta} + T_{\\alpha b}', ['T_{\\alpha\\beta}', 'T_{\\alpha b}']],
    ['\\Delta T = T_2 - T_1', ['\\Delta T', 'T_2', 'T_1']],
    ["f'(x) + x'", ['f', 'x']],
    ['{F}_x', ['F_x']],
    ['\\mathrm{Re}_D + \\mathit{Nu}', ['\\mathrm{Re}_D', '\\mathit{Nu}']],
    ['σ + \\sigma', ['\\sigma']],
    ['\\overline{ab}', ['a', 'b']],
    ['\\mathbf{A}^T (B C)^{T}', ['\\mathbf{A}', 'B', 'C']],
  ])('reads %s', (formula, expected) => expect(keys(formula)).toEqual(expected));

  it.each([
    ['numbers, operators and functions', '2 \\cdot 10^{3} \\pm \\sin(4) + \\log_{10} 5', []],
    ['text and upright words', '5\\,\\mathrm{mm} \\text{ if } \\operatorname{Re} + x', ['x']],
    ['formulas in text', 'a \\text{ for $b > 0$ and c}', ['a', 'b']],
    ['units', '\\SI[per-mode=symbol]{5}{N} + \\qty{3}{mm} + \\unit{Pa} + \\num{1e5}', []],
    ['labels and lengths', 'a \\label{eq:b} \\tag{c} \\\\[2pt] \\hspace{2em} b', ['a', 'b']],
    ['environments', '\\begin{array}{ccc} a & b \\end{array}', ['a', 'b']],
    ['colors', '\\color{red} a + \\textcolor{blue}{b}', ['a', 'b']],
    ['numbers with a letter', 'e^{-\\lambda t} + 2\\pi r', ['\\lambda', 't', 'r']],
    ['sets of numbers', 'x \\in \\mathbb{R}', ['x']],
  ])('leaves out %s', (_name, formula, expected) => expect(keys(formula)).toEqual(expected));

  it('knows an e and a pi with an index or a square', () => {
    expect(keys('e^2 + \\pi_c')).toEqual(['e', '\\pi_c']);
  });

  it.each([
    ['\\int_0^L w(x) dx', ['L', 'w', 'x']],
    ['\\int x\\, d x', ['x']],
    ['\\int f(\\varphi)\\,\\mathrm{d}\\varphi', ['f', '\\varphi']],
    ['\\frac{d^2 w}{dx^2}', ['w', 'x']],
    ['\\frac{d}{d t} v', ['t', 'v']],
    ['p dV = T dS', ['p', 'V', 'T', 'S']],
    ['\\frac{d}{2} + b d^2 + bdh', ['d', 'b', 'h']],
  ])('knows the d of %s', (formula, expected) => expect(keys(formula)).toEqual(expected));

  it('leaves out what a sum counts with', () => {
    expect(keys('\\sum_{i=1}^{n} x_i + \\prod\\limits_{q \\in Q} q')).toEqual(['n', 'x_i', 'Q']);
    expect(keys('\\sum^n_{k=1} a_{k+1}')).toEqual(['n', 'a_k']);
    // Also in other formulas, such as "for i = 1, 2".
    expect(keys('x_{ij} \\] and \\[ i, j')).toEqual(['x_{ij}']);
    expect(keys('k x')).toEqual(['k', 'x']);
  });
});

describe('commands of the document', () => {
  it.each([
    ['\\newcommand{\\Re}{\\mathrm{Re}}', '\\Re_D = \\Re', ['\\Re_D', '\\Re']],
    ['\\newcommand\\Ey{E_{\\mathrm{y}}}', '\\Ey + E', ['\\Ey', 'E']],
    ['\\newcommand{\\vect}[1]{\\boldsymbol{\\mathbf{#1}}}', '\\vect{F} + \\vect F', ['\\vect{F}']],
    ['\\newcommand{\\dd}{\\mathrm{d}}', '\\int x \\dd x', ['x']],
    ['\\DeclareMathOperator{\\grad}{grad}', '\\grad T', ['T']],
    ['\\newcommand{\\load}{\\qty{5}{\\kilo\\newton}}', 'F = \\load', ['F']],
    ['\\newcommand{\\kN}{\\mathrm{kN}}', 'F = 5\\,\\kN', ['F']],
    ['\\newcommand{\\law}{F = m a}', '\\law', ['F', 'm', 'a']],
    ['\\newcommand{\\pd}[2]{\\frac{\\partial #1}{\\partial #2}}', '\\pd{u}{x}', ['u', 'x']],
    ['\\def\\eps{\\varepsilon}', '\\eps_x', ['\\eps_x']],
  ])('reads %s', (definition, formula, expected) =>
    expect(keys(formula, definition)).toEqual(expected),
  );
});

describe('where symbols are', () => {
  it('reads all kinds of formulas, and not comments, listings or the settings', () => {
    const text = String.raw`\newcommand{\x}{$A$}
\begin{document}
$a$, \(b\), $$c$$ and \$ 5 % $d$
\begin{align*} f &= g \\ h &= k \end{align*}
\begin{verbatim}
$l$
\end{verbatim}
\verb|$m$| \footnote{In $n$.} \url{x$o$}
\begin{alignat}{2} p &= q \end{alignat}
\ensuremath{r} \newcommand{\y}{$s$} \nomenclature{$t$}{Time}
\end{document}`;
    const found = findSymbols([{ file: 'a.tex', text }]).map(({ key }) => key);
    expect(found).toEqual([...'abcfghknpqr']);
  });

  it('gives the first use in the first file, with Windows line ends too', () => {
    const symbols = findSymbols([
      { file: 'main.tex', text: '\\begin{document}\r\nNo $\r\n\r\nend \r\n$ F_{x} $' },
      { file: 'part.tex', text: 'Text with $F_x$ and $E$.' },
    ]);
    expect(symbols).toMatchObject([
      { key: 'F_x', code: 'F_{x}', file: 'main.tex' },
      { key: 'E', file: 'part.tex', from: 21 },
    ]);
  });

  it('reads the cells of a list', () => {
    expect(symbolsOfCell('$F_{x}$')).toEqual(['F_x']);
    expect(symbolsOfCell('$x$, $y$')).toEqual(['x', 'y']);
    expect(symbolsOfCell('E')).toEqual(['E']);
    expect(symbolsOfCell('$\\pi$')).toEqual(['\\pi']);
    expect(symbolsOfCell('Symbol')).toEqual([]);
  });
});

it('sorts Latin letters before Greek ones', () => {
  const sorted = [
    '\\sigma_{max}',
    'b',
    '\\alpha',
    'F_x',
    'F',
    '\\sigma',
    'a',
    'A',
    '\\dot{m}',
    'x_{10}',
    'x_2',
    '\\Re',
  ];
  expect(sorted.toSorted(compareSymbols).join(' ')).toBe(
    'A a b F F_x \\dot{m} \\Re x_2 x_{10} \\alpha \\sigma \\sigma_{max}',
  );
});

it('names a symbol without LaTeX', () => {
  const names = ['\\sigma_{max}', '\\dot{m}', '\\bm{\\dot{\\omega}}_1', '\\Delta T', '\\Re'];
  expect(names.map(symbolName)).toEqual(['σ_max', '\u1e41', 'ω\u0307_1', 'ΔT', '\\Re']);
});
