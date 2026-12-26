import { describe, expect, it } from 'vitest';
import {
  changeQuantity,
  findTypedQuantity,
  insertQuantity,
  QuantityProblem,
  quantityFields,
  readQuantity,
  type QuantityFields,
} from './quantities.ts';
import { scanLatex } from './scanLatex.ts';
import { parseUnit, COMMON_UNITS, readUnitParts, writeUnit } from './units.ts';
import { DEFAULT_UNIT_SETTINGS, readUnitSettings, type UnitSettings } from './unitSettings.ts';
import type { TextEdit } from './visualEdits.ts';

const LOADED: UnitSettings = { ...DEFAULT_UNIT_SETTINGS, isLoaded: true };

/** The settings of a document with these lines above its text. */
const settingsFor = (lines: string, rest = '', others: Record<string, string> = {}) =>
  readUnitSettings(
    [
      {
        file: 'main.tex',
        text: `\\documentclass{article}\n${lines}\n\\begin{document}\n${rest}\n\\end{document}\n`,
      },
      ...Object.entries(others).map(([file, text]) => ({ file, text })),
    ],
    'main.tex',
  );

/** What the visual view shows for a command, with "_" for a small space. */
const shown = (code: string, settings = LOADED) =>
  readQuantity(code, scanLatex(code)[0]!, settings)?.shown.replaceAll('\u202f', '_') ?? null;

const apply = (text: string, { changes }: TextEdit) =>
  changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );

// All of these were compared with the text of real PDFs; see docs/FINDINGS.md.
describe('readQuantity', () => {
  it.each([
    ['\\qty{5}{\\newton\\metre}', '5_N_m'],
    ['\\SI{5}{\\newton\\metre}', '5_N_m'],
    ['\\qty{3}{\\metre\\per\\second\\squared}', '3_m_s⁻²'],
    ['\\qty[per-mode=symbol]{3}{\\metre\\per\\second}', '3_m/s'],
    ['\\qty[per-mode=symbol]{3}{\\joule\\per\\mole\\per\\kelvin}', '3_J/(mol_K)'],
    ['\\qty[per-mode=symbol]{3}{\\joule\\per\\mole\\kelvin}', '3_J_K/mol'],
    ['\\qty[per-mode=symbol]{5}{\\per\\second}', '5/s'],
    ['\\unit[per-mode=symbol]{\\per\\second}', '1/s'],
    ['\\qty{3}{\\metre\\per\\second\\tothe{-2}}', '3_m_s²'],
    ['\\qty{1}{\\cubic\\centi\\metre}', '1_cm³'],
    ['\\num{1.5e3}', '1.5_×_10³'],
    ['\\num{e-3}', '10⁻³'],
    ['\\num{12345.67891}', '12_345.678_91'],
    ['\\num{1234}', '1234'],
    ['\\num{1,5}', '1.5'],
    ['\\num{.5}', '0.5'],
    ['\\num{+5}', '5'],
    ['\\num{-5}', '−5'],
    ['\\qty{4.27(3)e5}{\\milli\\metre}', '4.27(3)_×_10⁵_mm'],
    ['\\num{4.27 +- 0.3}', '4.27(30)'],
    ['\\qty{50}{\\percent}', '50_%'],
    ['\\qty{20}{\\degreeCelsius}', '20_°C'],
    ['\\qty{20}{\\degree}', '20°'],
    ['\\qty{2}{\\kilo\\ohm}', '2_kΩ'],
    ['\\qty{2}{\\um}', '2_µm'],
    ['\\unit{\\kg\\per\\m\\cubed}', 'kg_m⁻³'],
    ['\\ang{45;30;15}', '45°30′15″'],
    ['\\ang{-1.5}', '−1.5°'],
    ['\\qtyrange{1}{5}{\\metre}', '1_m to 5_m'],
    ['\\numrange{1}{5}', '1 to 5'],
    ['\\qtylist{1;2;3}{\\metre}', '1_m, 2_m and 3_m'],
    // LaTeX ignores the space here, and so must the visual view.
    ['\\qty{5}{N m}', '5_Nm'],
    ['\\qty{5}{N.m}', '5_N_m'],
    ['\\qty{5}{m/s^2}', '5_m/s²'],
  ])('shows %s as in the PDF', (code, text) => {
    expect(shown(code)).toBe(text);
  });

  it.each([
    '\\qty[round-mode=places]{5}{\\metre}',
    '\\qty{5}{\\metre\\of{x}}',
    '\\qty{5}{\\myunit}',
    '\\qty{5}{\\kilo}',
    '\\qty{5}{m²}', // siunitx loses these characters
    '\\qty{5}{µm}',
    '\\qty{\\pi}{\\metre}',
    '\\num{−5}',
    '\\num{<5}',
    '\\num{2x3}',
    '\\qty{}{\\metre}',
    '\\qty{5}',
    '\\SI{5}[a]{\\metre}',
    '\\qty[per-mode=fraction]{5}{\\metre\\per\\second}',
    '\\qty{5}{\\metre\\tothe{1/2}}',
    '\\section{5}',
  ])('leaves %s as code', (code) => {
    expect(shown(code)).toBeNull();
  });
});

describe('the settings of a document', () => {
  const SPEED = '\\qty{1234.5}{\\metre\\per\\second}';

  it('needs the package, also from another file', () => {
    expect(shown(SPEED, settingsFor(''))).toBeNull();
    expect(shown(SPEED, settingsFor('\\usepackage{siunitx}'))).toBe('1234.5_m_s⁻¹');
    const values = { 'values.tex': '\\usepackage{siunitx}\n' };
    expect(shown(SPEED, settingsFor('\\input{values}', '', values))).toBe('1234.5_m_s⁻¹');
    const style = { 'mine.sty': '\\RequirePackage[per-mode=symbol]{siunitx}\n' };
    expect(shown(SPEED, settingsFor('\\usepackage{mine}', '', style))).toBe('1234.5_m/s');
  });

  it.each([
    ['\\usepackage[per-mode=symbol]{siunitx}', '1234.5_m/s'],
    ['\\usepackage{siunitx}\n\\sisetup{locale = DE, per-mode = symbol}', '1234,5_m/s'],
    ['\\usepackage{siunitx}\n\\sisetup{group-minimum-digits=4}', '1_234.5_m_s⁻¹'],
    [
      '\\usepackage{siunitx}\n\\sisetup{inter-unit-product=\\ensuremath{{}\\cdot{}}}',
      '1234.5_m_·_s⁻¹',
    ],
    ['\\usepackage{siunitx}\n\\sisetup{table-format=2.1, detect-all}', '1234.5_m_s⁻¹'],
    ['\\usepackage{siunitx}\n\\sisetup{round-mode=places}', null],
    ['\\usepackage{siunitx}\n\\sisetup{color=red}', null],
    ['\\usepackage{siunitx}\n\\DeclareSIUnit\\metre{mtr}', '1234.5_mtr_s⁻¹'],
    ['\\usepackage{physics}\n\\usepackage{siunitx}', null],
    ['\\usepackage{siunitx}\n\\newcommand{\\qty}[2]{#1}', null],
  ])('follows %s', (lines, text) => {
    expect(shown(SPEED, settingsFor(lines))).toBe(text);
  });

  it('does not guess when the text changes the settings', () => {
    const settings = settingsFor('\\usepackage{siunitx}', '\\sisetup{per-mode=symbol}');
    expect(shown(SPEED, settings)).toBeNull();
    const table = settingsFor('\\usepackage{siunitx}', '\\sisetup{table-format=1.2}');
    expect(shown(SPEED, table)).toBe('1234.5_m_s⁻¹');
  });

  it('knows units of the document, if they are simple', () => {
    const settings = settingsFor(
      '\\usepackage{siunitx}\n\\DeclareSIUnit\\rpm{rpm}\n\\DeclareSIUnit{\\foo}{\\metre\\second}',
    );
    expect(shown('\\qty{5}{\\kilo\\rpm}', settings)).toBe('5_krpm');
    expect(shown('\\qty{5}{\\foo}', settings)).toBeNull();
    expect(parseUnit('rpm', settings.ownUnits)?.parts).toEqual([{ symbol: '\\rpm', power: 1 }]);
  });

  it('uses the words of the language', () => {
    const range = '\\qtyrange{1}{2}{\\metre}';
    const load = '\\usepackage{siunitx}';
    expect(shown(range, settingsFor(`\\usepackage[ngerman]{babel}${load}`))).toBe('1_m bis 2_m');
    expect(shown(range, settingsFor(`\\usepackage[polish]{babel}${load}`))).toBeNull();
    const mixed = settingsFor(`\\usepackage[ngerman]{babel}${load}`, '\\selectlanguage{english}');
    expect(shown(range, mixed)).toBeNull();
    expect(shown('\\qty{1}{\\metre}', mixed)).toBe('1_m');
  });
});

describe('typed units', () => {
  it.each([
    ['N m', '\\newton\\metre'],
    ['Nm', '\\newton\\metre'],
    ['kNm', '\\kilo\\newton\\metre'],
    ['kWh', '\\kWh'],
    ['m/s^2', '\\metre\\per\\second\\squared'],
    ['m s^-1', '\\metre\\per\\second'],
    ['m s⁻²', '\\metre\\per\\second\\squared'],
    ['kg*m^2', '\\kilo\\gram\\metre\\squared'],
    ['J/(kg K)', '\\joule\\per\\kilo\\gram\\per\\kelvin'],
    ['1/s', '\\per\\second'],
    ['µm', '\\micro\\metre'],
    ['μm', '\\micro\\metre'],
    ['mm^{4}', '\\milli\\metre\\tothe{4}'],
    ['GiB', '\\gibi\\byte'],
  ])('writes %s', (unit, code) => {
    const typed = parseUnit(unit)!;
    expect(writeUnit(typed.parts)).toBe(code);
    expect(typed.isClear).toBe(true);
  });

  it('refuses what it does not know, and what can mean two things', () => {
    for (const unit of ['beams', 'm/', 'm//s', 'J/(kg', 'kg)', 'm^0', '', 'as']) {
      expect(parseUnit(unit)).toBeNull();
    }
    expect(parseUnit('J/kg K')?.isClear).toBe(false);
  });

  it('offers only units that it can read again', () => {
    for (const unit of COMMON_UNITS) {
      const typed = parseUnit(unit);
      expect(typed?.isClear, unit).toBe(true);
      expect(readUnitParts(writeUnit(typed!.parts)), unit).not.toBeNull();
    }
  });
});

describe('changeQuantity', () => {
  /** Changes the only quantity of a text. Returns the new text, or the problem. */
  const edit = (code: string, change: Partial<QuantityFields>, settings = LOADED) => {
    const text = `A ${code} b.`;
    const node = scanLatex(text).find(({ kind }) => kind === 'chip')!;
    const quantity = readQuantity(text, node, settings)!;
    const fields = quantityFields(text, quantity, settings);
    const result = changeQuantity(text, quantity, fields, { ...fields, ...change }, settings);
    if (result instanceof QuantityProblem) return result.message;
    const after = apply(text, result);
    // What was promised is what the text shows then.
    const now = readQuantity(after, scanLatex(after)[0]!, settings);
    expect(now?.shown).toBe(result.shown);
    return after.slice(2, -3);
  };

  it('shows the fields as people type them', () => {
    const fieldsOf = (code: string, settings = LOADED) =>
      quantityFields(code, readQuantity(code, scanLatex(code)[0]!, settings)!, settings);
    expect(fieldsOf('\\qty{5}{\\newton\\metre}')).toEqual({ numbers: ['5'], unit: 'N m' });
    expect(fieldsOf('\\qty{ 5 }{\\metre\\per\\second}').unit).toBe('m s^-1');
    expect(fieldsOf('\\qty[per-mode=symbol]{5}{\\metre\\per\\second\\squared}').unit).toBe('m/s^2');
    expect(fieldsOf('\\num{5}')).toEqual({ numbers: ['5'], unit: '' });
    expect(fieldsOf('\\ang{45;30;}')).toEqual({ numbers: [`45° 30'`], unit: null });
    expect(fieldsOf('\\qtyrange{1}{2}{\\metre}')).toEqual({ numbers: ['1', '2'], unit: 'm' });
  });

  it('changes only what is different', () => {
    const text = '\\qty{ 5 }{\\newton\\metre}';
    const quantity = readQuantity(text, scanLatex(text)[0]!, LOADED)!;
    const fields = quantityFields(text, quantity, LOADED);
    expect(changeQuantity(text, quantity, fields, fields, LOADED)).toMatchObject({ changes: [] });
    const longer = changeQuantity(text, quantity, fields, { ...fields, unit: 'N mm' }, LOADED);
    expect(longer).toMatchObject({ changes: [{ from: 19, to: 19, insert: 'illi\\m' }] });
  });

  it.each([
    ['\\qty{5}{\\metre}', { numbers: ['6.5'] }, '\\qty{6.5}{\\metre}'],
    ['\\SI{5}{\\metre}', { unit: 'mm' }, '\\SI{5}{\\milli\\metre}'],
    ['\\qty{5}{N m}', { numbers: ['7'] }, '\\qty{7}{N m}'],
    ['\\qty{5}{\\metre}', { numbers: ['12,000'] }, '\\qty{12000}{\\metre}'],
    ['\\qty{5}{\\metre}', { numbers: ['−1.5 × 10^3'] }, '\\qty{-1.5e3}{\\metre}'],
    ['\\qty{5}{\\metre}', { numbers: ['4.27 ± 0.03'] }, '\\qty{4.27+-0.03}{\\metre}'],
    // The text looks as it was typed, so a slash needs the option.
    ['\\qty{5}{\\metre}', { unit: 'm/s' }, '\\qty[per-mode=symbol]{5}{\\metre\\per\\second}'],
    ['\\qty{5}{\\metre}', { unit: 'm s^-1' }, '\\qty{5}{\\metre\\per\\second}'],
    [
      '\\qty[per-mode=symbol]{5}{\\metre\\per\\second}',
      { unit: 'm s^-1' },
      '\\qty[per-mode=power]{5}{\\metre\\per\\second}',
    ],
    ['\\qty{5}{\\metre}', { unit: '' }, '\\num{5}'],
    ['\\num{5}', { unit: 'mm' }, '\\qty{5}{\\milli\\metre}'],
    ['\\ang{45}', { numbers: [`45° 30' 15"`] }, '\\ang{45;30;15}'],
    ['\\qtyrange{1}{2}{\\metre}', { numbers: ['1', '3'] }, '\\qtyrange{1}{3}{\\metre}'],
    ['\\qtylist{1;2}{\\metre}', { numbers: ['1; 2; 3'] }, '\\qtylist{1;2;3}{\\metre}'],
    ['\\unit{\\metre}', { unit: '%' }, '\\unit{\\percent}'],
  ])('writes %s with %j', (code, change, result) => {
    expect(edit(code, change)).toBe(result);
  });

  it('says what is wrong', () => {
    expect(edit('\\qty{5}{\\metre}', { numbers: ['five'] })).toContain('Write a number');
    expect(edit('\\qty{5}{\\metre}', { numbers: [''] })).toContain('Write a number');
    expect(edit('\\qty{5}{\\metre}', { unit: 'beams' })).toContain(
      'does not know the unit "beams"',
    );
    expect(edit('\\qty{5}{\\metre}', { unit: 'J/kg K' })).toContain('brackets');
    expect(edit('\\unit{\\metre}', { unit: '' })).toContain('Write a unit');
    expect(edit('\\ang{45}', { numbers: ['north'] })).toContain('Write an angle');
  });

  it('follows the settings of the document', () => {
    const german = settingsFor('\\usepackage{siunitx}\n\\sisetup{locale=DE,per-mode=symbol}');
    expect(edit('\\qty{5}{\\metre}', { numbers: ['1,234'], unit: 'm/s' }, german)).toBe(
      '\\qty{1,234}{\\metre\\per\\second}',
    );
  });
});

describe('insertQuantity', () => {
  const TEXT = '\\documentclass{article}\n\\begin{document}\nText \n\\end{document}\n';
  const at = TEXT.indexOf('Text ') + 5;
  const insert = (fields: QuantityFields, settings: UnitSettings, text = TEXT, from = at) =>
    insertQuantity(text, { from, to: from }, fields, settings) as Exclude<
      ReturnType<typeof insertQuantity>,
      QuantityProblem
    >;

  it('loads the package once', () => {
    const edit = insert({ numbers: ['5'], unit: 'N m' }, DEFAULT_UNIT_SETTINGS);
    const after = apply(TEXT, edit);
    expect(after).toContain('\\documentclass{article}\n\\usepackage{siunitx}\n');
    expect(after).toContain('Text \\qty{5}{\\newton\\metre}\n');
    expect(after.slice(0, edit.cursor)).toMatch(/\\metre\}$/);
    expect(edit.needsPackage).toBe(false);
    expect(insert({ numbers: ['5'], unit: 'N m' }, LOADED).changes).toHaveLength(1);
  });

  it('says when another file needs the package', () => {
    const edit = insert({ numbers: ['5'], unit: 'm' }, DEFAULT_UNIT_SETTINGS, 'Text', 4);
    expect(edit).toMatchObject({ needsPackage: true, changes: [{ insert: '\\qty{5}{\\metre}' }] });
  });

  it('chooses the command that the document uses', () => {
    const old = settingsFor('\\usepackage{siunitx}', '\\SI{1}{\\metre}');
    expect(insert({ numbers: ['5'], unit: 'm' }, old).changes[0]!.insert).toBe('\\SI{5}{\\metre}');
    const physics = settingsFor('\\usepackage{siunitx}\\usepackage{physics}');
    expect(insert({ numbers: ['5'], unit: 'm' }, physics).changes[0]!.insert).toMatch(/^\\SI/);
    expect(insert({ numbers: ['5'], unit: '' }, LOADED).changes[0]!.insert).toBe('\\num{5}');
    expect(insert({ numbers: [''], unit: 'm' }, LOADED).changes[0]!.insert).toBe('\\unit{\\metre}');
  });
});

describe('findTypedQuantity', () => {
  /** Reads what is before the cursor, which is at the "|". */
  const find = (marked: string, settings = LOADED) => {
    const cursor = marked.indexOf('|');
    const text = marked.replace('|', '');
    const found = findTypedQuantity(text, cursor, settings);
    if (!found) return null;
    const { numbers, unit } = found.fields;
    return `${numbers[0]!}/${unit}/${text.slice(found.range.from, found.range.to)}`;
  };

  it.each([
    ['A force of 5 N|', '5/N/5 N'],
    ['A moment of 5 Nm|', '5/Nm/5 Nm'],
    ['A moment of 5 N m|', '5/N m/5 N m'],
    ['about 4.27 mm |', '4.27/mm/4.27 mm'],
    ['about 4.27mm.|', '4.27/mm/4.27mm'],
    ['It has 20 °C|', '20/°C/20 °C'],
    ['It has 20\\textdegree{}C|', '20/°C/20\\textdegree{}C'],
    ['Of these, 50 \\%|', '50/%/50 \\%'],
    ['We drive 3 m/s|', '3/m/s/3 m/s'],
    ['It takes 9.81 m/s\\textasciicircum{}2|', '9.81/m/s^2/9.81 m/s\\textasciicircum{}2'],
    ['It takes 9.81 m/s²|', '9.81/m/s²/9.81 m/s²'],
    ['in 3 s|', '3/s/3 s'],
    ['(−5 °C|', '−5/°C/−5 °C'],
    ['With \\textbf{5 kN|} more', '5/kN/5 kN'],
    ['A current of 5 A.|', '5/A/5 A'],
    ['A current of 2.5 A|', '2.5/A/2.5 A'],
    ['at 5 m and 3 kg|', '3/kg/3 kg'],
    ['5~kN|', '5/kN/5~kN'],
    ['\\ref{a} has 5 kN|', '5/kN/5 kN'],
  ])('finds %s', (text, result) => {
    expect(find(text)).toBe(result);
  });

  it.each([
    'with 5 A| students',
    'with 5 A |',
    'has 5 A students|',
    'costs 5 m|e',
    'about 1 in|',
    'about 2 a|',
    'the 1990s|',
    'in 2020 A|',
    'since 2019 s|',
    'Figure 3 m|',
    'Fig. 3 mm|',
    'Table 2 h|',
    'step 5 s|',
    'about \\$5 m|',
    'about €5 m|',
    'EUR 5 m|',
    'at 3 pm|',
    'the 2nd|',
    'a 3D|',
    'about 50\\%|',
    'about 45°|',
    'has 5 beams|',
    '5 ± 0.1 mm|',
    '10--20 mm|',
    'A4 5m|',
    'x3 m|',
    '1.2.3 m|',
    '$x = 5 N$|',
    '% has 5 N|',
    '\\qty{5}{\\newton}|',
    '\\includegraphics[width=5 mm|]{a}',
    'about 1,5 mm|x',
    '5 J/kg K|',
  ])('does not disturb after %s', (text) => {
    expect(find(text)).toBeNull();
  });

  it('is quiet when the settings are not known', () => {
    expect(find('5 mm|', { ...LOADED, style: null })).toBeNull();
    expect(find('5 mm|', DEFAULT_UNIT_SETTINGS)).toBe('5/mm/5 mm');
  });
});
