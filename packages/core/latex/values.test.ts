import { describe, expect, it } from 'vitest';
import { scanLatex } from './scanLatex.ts';
import { readUnit, unitCommands } from './units.ts';
import {
  changeValues,
  countUses,
  findQuantity,
  hasOnlyValues,
  includeValues,
  nameProblem,
  parseQuantity,
  quantityRange,
  readDraft,
  readValues,
  readValueUse,
  showQuantity,
  usesValues,
  valueCommand,
  type ReportValue,
} from './values.ts';

describe('units', () => {
  it.each([
    ['mm', '\\milli\\metre'],
    ['m', '\\metre'],
    ['kg/m³', '\\kilo\\gram\\per\\metre\\cubed'],
    ['N m', '\\newton\\metre'],
    ['m/s²', '\\metre\\per\\second\\squared'],
    ['°C', '\\degreeCelsius'],
    ['%', '\\percent'],
    ['mm^4', '\\milli\\metre\\tothe{4}'],
    ['µm', '\\micro\\metre'],
    ['min', '\\minute'],
  ])('translates %s and back', (unit, code) => {
    expect(unitCommands(unit)).toBe(code);
    expect(readUnit(code)).toBe(unit);
  });

  it('knows other ways to write a unit', () => {
    expect(unitCommands('N·mm')).toBe('\\newton\\milli\\metre');
    expect(unitCommands('mm2')).toBe('\\milli\\metre\\squared');
    expect(unitCommands('ml')).toBe('\\milli\\litre');
    expect(unitCommands('mol/l')).toBe('\\mole\\per\\litre');
    expect(unitCommands('beams')).toBeNull();
    expect(readUnit('kW.h/m^2')).toBe('kW h/m^2');
  });
});

describe('parseQuantity', () => {
  it.each([
    ['4.27 mm', '4.27', 'mm'],
    ['4.27~mm', '4.27', 'mm'],
    ['$4.27\\,\\mathrm{mm}$', '4.27', 'mm'],
    ['-5\\%', '-5', '%'],
    ['12,000', '12,000', ''],
    ['$2.1 \\times 10^{5}$~MPa', null, null],
    ['$2.1 \\times 10^{5}$', '2.1e5', ''],
    ['\\SI{4.27}{\\milli\\metre}', '4.27', 'mm'],
    ['\\qty[per-mode=symbol]{3}{\\metre\\per\\second}', '3', 'm/s'],
    ['5 beams', null, null],
    ['Figure 3', null, null],
    ['4,27', null, null],
  ])('reads %s', (code, number, unit) => {
    expect(parseQuantity(code)).toEqual(number === null ? null : { number, unit });
  });
});

const VALUE: ReportValue = {
  name: 'max deflection',
  command: 'maxDeflection',
  number: '4.27',
  unit: 'mm',
};

describe('the file with the values', () => {
  it('adds, changes and removes values, and keeps the rest', () => {
    let text = changeValues('', { kind: 'set', value: VALUE });
    expect(text).toContain('\\newcommand{\\maxDeflection}{\\qty{4.27}{\\milli\\metre}}\n');
    expect(readValues(text)).toEqual([VALUE]);
    const load = { name: 'Load case 2', command: 'loadCaseTwo', number: '5', unit: 'kN/m' };
    text = changeValues(text, { kind: 'set', value: load });
    text = changeValues(text, { kind: 'set', value: { ...VALUE, number: '5,000.5' } });
    expect(text).toContain('{\\qty{5000.5}{\\milli\\metre}}');
    expect(text).toContain(
      '{\\qty[per-mode=symbol]{5}{\\kilo\\newton\\per\\metre}} % Load case 2\n',
    );
    expect(readValues(text)).toEqual([{ ...VALUE, number: '5000.5' }, load]);
    expect(hasOnlyValues(text)).toBe(true);
    text = changeValues(text, { kind: 'remove', command: 'maxDeflection' });
    expect(readValues(text)).toEqual([load]);
  });

  it('keeps values that are no numbers', () => {
    const steel = { name: 'steel grade', command: 'steelGrade', number: 'S235 & 5%', unit: '' };
    const text = changeValues('', { kind: 'set', value: steel });
    expect(readValues(text)).toEqual([steel]);
  });

  it('ignores commands of another kind', () => {
    expect(readValues('\\newcommand{\\vect}[1]{#1}\n\\newcommand{\\x}{\\alpha}')).toEqual([]);
    expect(hasOnlyValues('\\newcommand{\\a}{1} % x\nSome text')).toBe(false);
  });

  it('is read before the document starts', () => {
    const text = '\\documentclass{article}\n\\begin{document}\n\\end{document}';
    expect(includeValues(text)!.changes).toEqual([
      { from: 24, to: 24, insert: '\\input{values}\n' },
    ]);
    expect(usesValues([text])).toBe(false);
    expect(usesValues(['\\input{values.tex}'])).toBe(true);
    expect(usesValues(['% \\input{values}'])).toBe(false);
  });
});

it('names values', () => {
  expect(valueCommand('Load case 2')).toBe('loadCaseTwo');
  expect(valueCommand('größte Kraft')).toBe('grossteKraft');
  expect(nameProblem('max deflection', [])).toBeNull();
  expect(nameProblem('max deflection', ['\\maxDeflection{}'])).toContain('in use');
  expect(nameProblem('angle', [])).toContain('two words');
  expect(nameProblem('12', [])).toBeNull();
  expect(nameProblem('?', [])).toContain('letters');
});

it('finds the same number elsewhere', () => {
  const text =
    'It is 4.27 mm, 4.27~mm, 4.27 m, 14.27 mm, 4.27 and 4.275 mm. % 4.27 mm\n4.27\\,mm \\cite{4.27 mm}';
  const shown = (unit: string) =>
    findQuantity(text, { number: '4.27', unit }).map(({ from, to }) => text.slice(from, to));
  expect(shown('mm')).toEqual(['4.27 mm', '4.27~mm', '4.27\\,mm']);
  expect(shown('')).toEqual(['4.27']);
  const percent = 'Up 5\\% or 5 \\% or 5.';
  expect(findQuantity(percent, { number: '5', unit: '%' })).toHaveLength(2);
});

it('shows and counts values', () => {
  expect(showQuantity({ number: '-2.1e5', unit: 'm/s²' })).toBe('−2.1 × 10⁵\u00a0m/s²');
  const text = 'A \\maxDeflection{} b \\maxDeflection.';
  expect(countUses(text).get('maxDeflection')).toBe(2);
  const used = scanLatex(text).map((node) => readValueUse(text, node, [VALUE])?.name);
  expect(used).toEqual(['max deflection', 'max deflection']);
});

it('takes the whole number', () => {
  const taken = (text: string, part: string) => {
    const from = text.indexOf(part);
    const range = quantityRange(text, { from, to: from + part.length });
    return text.slice(range.from, range.to);
  };
  expect(taken('a \\qty{4}{\\metre} b', '4')).toBe('\\qty{4}{\\metre}');
  expect(taken('a $4.27$ b', '4.27')).toBe('$4.27$');
  expect(taken('a 4.27 mm b', ' 4.27 mm ')).toBe('4.27 mm');
});

it('reads a selection, but not the numbers of commands', () => {
  const read = (text: string, part: string, isWanted = false) => {
    const from = text.lastIndexOf(part);
    const draft = readDraft(text, scanLatex(text), { from, to: from + part.length }, isWanted);
    return draft && [draft.number, draft.unit];
  };
  expect(read('It is 4.27~mm.', '4.27~mm')).toEqual(['4.27', 'mm']);
  expect(read('It is 5\\%.', '5\\%')).toEqual(['5', '%']);
  expect(read('It is $x = 5$.', '5')).toEqual(['5', '']);
  expect(read('It is \\qty{5}{\\metre}.', '5')).toEqual(['5', 'm']);
  expect(read('\\vspace{5mm}', '5mm')).toBeNull();
  expect(
    read(
      '\\documentclass[12pt]{article}\\usepackage[margin=2cm]{geometry}\\begin{document}\\end{document}',
      '2cm',
    ),
  ).toBeNull();
  expect(read('Steel S235 is', 'S235')).toBeNull();
  expect(read('Steel S235 is', 'S235', true)).toEqual(['S235', '']);
});
