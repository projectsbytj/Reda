/**
 * Tests that editing an equation visually changes as little of the source as possible.
 */

import { describe, expect, it } from 'vitest';
import {
  describeFormula,
  findMacros,
  isSafeFormula,
  mergeFormula,
  toStandardLatex,
} from './formula.ts';
import { scanLatex, type MathNode } from './scanLatex.ts';

const describeText = (text: string) => {
  const formula = describeFormula(text, scanLatex(text)[0] as MathNode);
  const { editable } = formula;
  return { ...formula, editable: editable && text.slice(editable.from, editable.to) };
};

describe('mergeFormula', () => {
  it('keeps the source when nothing changed', () => {
    expect(mergeFormula('a  &=  b', 'a & =b', 'a & =b')).toBe('a  &=  b');
  });

  it('changes only the edited part', () => {
    const original = 'F_{x}  =  m \\cdot a';
    expect(mergeFormula(original, 'F_{x}=m\\cdot a', 'F_{x}=2m\\cdot a')).toBe(
      'F_{x}  =  2m \\cdot a',
    );
    expect(mergeFormula(original, 'F_{x}=m\\cdot a', 'F_{x}=m\\cdot a+b')).toBe(
      'F_{x}  =  m \\cdot a+b',
    );
    expect(mergeFormula(original, 'F_{x}=m\\cdot a', 'F_{x}=m a')).toBe('F_{x}  =  m a');
  });

  it('keeps a command apart from the next letter', () => {
    expect(mergeFormula('\\pi', '\\pi', '\\pi r')).toBe('\\pi r');
    expect(mergeFormula('x r', 'xr', '\\pi r')).toBe('\\pi r');
    expect(mergeFormula('\\pi+r', '\\pi+r', '\\pi r')).toBe('\\pi r');
  });

  it('uses the new version when the notation changed too', () => {
    expect(mergeFormula('a\\over b', '\\frac{a}{b}', '\\frac{a}{c}')).toBe('\\frac{a}{c}');
  });
});

describe('toStandardLatex', () => {
  it('replaces commands that only MathLive has', () => {
    expect(toStandardLatex('\\int x\\differentialD x')).toBe('\\int xdx');
    expect(toStandardLatex('\\exponentialE^{\\imaginaryI\\pi}')).toBe('e^{i\\pi}');
    expect(toStandardLatex('\\frac{1}{\\placeholder{}}')).toBe('\\frac{1}{}');
    expect(toStandardLatex('\\bm{x}')).toBe('\\boldsymbol{x}');
  });
});

describe('describeFormula', () => {
  it('leaves labels out of the editable part', () => {
    const text = '\\begin{equation}\\label{eq:a}\n  F = ma\n\\end{equation}';
    expect(describeText(text)).toEqual({ latex: 'F = ma', editable: 'F = ma' });
  });

  it('only shows formulas that the editor would damage', () => {
    const text = '\\begin{align}a &= b \\label{x} \\\\ c &= d \\label{y}\\end{align}';
    expect(describeText(text)).toEqual({
      latex: '\\begin{align*}a &= b  \\\\ c &= d\\end{align*}',
      editable: null,
    });
  });

  it('recognises dangerous commands', () => {
    expect(isSafeFormula('\\htmlData{x=1}{y}')).toBe(false);
    expect(isSafeFormula('\\href{javascript:1}{y}')).toBe(false);
    expect(isSafeFormula('\\frac{a}{b}')).toBe(true);
  });
});

describe('findMacros', () => {
  it('reads definitions, except comments and dangerous ones', () => {
    const text =
      '\\newcommand{\\vect}[1]{\\mathbf{#1}}\n% \\newcommand{\\no}{x}\n\\newcommand\\R{\\mathbb{R}}\n\\newcommand{\\bad}{\\href{a}{b}}\\DeclareMathOperator{\\sgn}{sgn}';
    expect(findMacros(text)).toEqual({
      vect: { def: '\\mathbf{#1}', args: 1 },
      R: { def: '\\mathbb{R}', args: 0 },
      sgn: { def: '\\operatorname{sgn}', args: 0 },
    });
  });
});
