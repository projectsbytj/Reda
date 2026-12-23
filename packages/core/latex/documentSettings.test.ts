import { describe, expect, it } from 'vitest';
import { findCommands } from './commands.ts';
import {
  changeSetting,
  NO_DATE,
  readLength,
  readSettingsOf,
  TODAY,
  type SettingName,
} from './documentSettings.ts';

const doc = (settings: string, body = 'Text.') =>
  `${settings}\n\\begin{document}\n${body}\n\\end{document}\n`;
const REPORT = doc(
  [
    '\\documentclass[11pt,a4paper]{article}',
    '\\usepackage[margin=2.5cm]{geometry}',
    '\\usepackage{amsmath} % for the equations',
    '',
    '\\title{Beams \\& bars}',
    '\\author{A. Student}',
    '\\date{\\today}',
    '',
  ].join('\n'),
  '\\maketitle\nText.',
);

/** Changes a setting and returns the new text. */
function change(text: string, name: SettingName, value: string): string {
  const { changes } = changeSetting(text, name, value) ?? { changes: [] };
  return changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );
}

/** The value after a change, read again. */
const roundTrip = (text: string, name: SettingName, value: string) =>
  readSettingsOf(change(text, name, value))?.[name];

describe('findCommands', () => {
  it('leaves out comments, listings and definitions', () => {
    const text = [
      '% \\label{a}',
      '\\verb|\\label{b}| \\label{c}',
      '\\begin{verbatim}\\label{d}\\end{verbatim}',
      '\\newcommand{\\x}[1]{\\label{e}} \\newcommand\\y{\\label{f}}',
      '\\caption{A \\label{g}} \\% \\label {h}',
    ].join('\n');
    const labels = findCommands(text, /^label$/).map(({ args }) =>
      text.slice(args[0]!.from, args[0]!.to),
    );
    expect(labels).toEqual(['c', 'g', 'h']);
  });
});

describe('reading settings', () => {
  it('reads the settings of a normal report', () => {
    expect(readSettingsOf(REPORT)).toEqual({
      title: { value: 'Beams & bars', isCustom: false },
      author: { value: 'A. Student', isCustom: false },
      date: { value: TODAY, isCustom: false },
      fontSize: { value: '11pt', isCustom: false },
      paper: { value: 'a4paper', isCustom: false },
      margin: { value: '2.5cm', isCustom: false },
      lineSpacing: { value: '', isCustom: false },
      columns: { value: '1', isCustom: false },
      pageNumbers: { value: '', isCustom: false },
      citationStyle: { value: '', isCustom: false },
      hasReferences: false,
      custom: ['\\usepackage{amsmath}'],
    });
  });

  it('is null for an included file', () => {
    expect(readSettingsOf('\\section{One}')).toBeNull();
  });

  it('marks what it cannot show completely', () => {
    const settings = readSettingsOf(
      doc(
        '\\documentclass{IEEEtran}\n\\usepackage[left=2cm,right=3cm]{geometry}\n\\usepackage{fancyhdr}\n\\title{A \\textbf{b}}\n\\linespread{1.3}',
      ),
    )!;
    expect(settings.title).toEqual({ value: 'A b', isCustom: true });
    expect(settings.margin).toEqual({ value: 'left=2cm, right=3cm', isCustom: true });
    expect(settings.lineSpacing).toEqual({ value: '1.3', isCustom: true });
    expect(settings.pageNumbers.isCustom).toBe(true);
    expect(settings.columns.value).toBe('2');
  });

  it('lists the code that it does not know', () => {
    const { custom } = readSettingsOf(
      doc(
        '\\documentclass{article}\n\\newcommand{\\kN}{\n  \\mathrm{kN}\n}\n% note\n\\pagestyle{fancy}\n\\parindent=0pt\n\\onehalfspacing',
      ),
    )!;
    expect(custom).toEqual([
      '\\newcommand{\\kN}{ \\mathrm{kN} }',
      '\\pagestyle{fancy}',
      '\\parindent=0pt',
    ]);
  });
});

describe('changing settings', () => {
  it('changes only the code of the setting', () => {
    expect(change(REPORT, 'title', 'Test 100%')).toBe(
      REPORT.replace('Beams \\& bars', 'Test 100\\%'),
    );
    expect(change(REPORT, 'fontSize', '12pt')).toBe(REPORT.replace('11pt,a4paper', 'a4paper,12pt'));
    expect(change(REPORT, 'margin', '1in')).toBe(REPORT.replace('margin=2.5cm', 'margin=1in'));
    expect(change(REPORT, 'date', NO_DATE)).toBe(REPORT.replace('\\today', ''));
  });

  it('does nothing if the value stays the same', () => {
    expect(changeSetting(REPORT, 'title', 'Beams & bars')).toBeNull();
    expect(changeSetting(REPORT, 'margin', '2.5cm')).toBeNull();
  });

  it('adds a title that is visible in the PDF', () => {
    const text = change(doc('\\documentclass{article}'), 'title', 'New');
    expect(text).toBe(doc('\\documentclass{article}\n\\title{New}', '\\maketitle\nText.'));
    // A letter has no title page.
    expect(change(doc('\\documentclass{letter}'), 'title', 'New')).not.toContain('maketitle');
  });

  it.each([
    ['fontSize', '10pt'],
    ['paper', 'letterpaper'],
    ['margin', '1in'],
    ['lineSpacing', '1.15'],
    ['lineSpacing', '1.5'],
    ['lineSpacing', '2'],
    ['columns', '2'],
    ['pageNumbers', 'none'],
    ['date', '1 May 2027'],
  ] as const)('sets %s to %s and back, in any document', (name, value) => {
    for (const text of [
      REPORT,
      doc('\\documentclass{article}'),
      doc('\\documentclass{IEEEtran}'),
    ]) {
      expect(roundTrip(text, name, value)).toEqual({ value, isCustom: false });
    }
    const bare = doc('\\documentclass{article}');
    const back = change(change(bare, name, value), name, name === 'columns' ? '1' : '');
    // The package for the line spacing may stay, because it changes nothing by itself.
    expect(back.replace('\\usepackage{setspace}\n', '')).toBe(bare);
  });

  it('replaces separate margins and keeps the other options', () => {
    const text = doc(
      '\\documentclass{article}\n\\usepackage[left=2cm,a4paper]{geometry}\n\\geometry{top=1cm}',
    );
    expect(change(text, 'margin', '2cm')).toBe(
      doc('\\documentclass{article}\n\\usepackage[margin=2cm,a4paper]{geometry}'),
    );
    expect(change(text, 'margin', '')).toBe(
      doc('\\documentclass{article}\n\\usepackage[a4paper]{geometry}'),
    );
    expect(roundTrip(text, 'paper', 'letterpaper')?.value).toBe('letterpaper');
  });

  it('keeps geometry while another command needs it', () => {
    const text = doc(
      '\\documentclass{article}\n\\usepackage[margin=2cm]{geometry}\n\\geometry{a4paper}',
    );
    expect(change(text, 'margin', '')).toBe(
      doc('\\documentclass{article}\n\\usepackage{geometry}\n\\geometry{a4paper}'),
    );
  });

  it('shows page numbers again', () => {
    const text = doc('\\documentclass{article}\n\\pagestyle{empty}\n\\pagenumbering{gobble}');
    expect(change(text, 'pageNumbers', '')).toBe(doc('\\documentclass{article}'));
  });

  it('changes the citation style where it is', () => {
    const list = doc('\\documentclass{article}', '\\bibliography{references}');
    const text = change(list, 'citationStyle', 'unsrt');
    expect(text).toContain('\\bibliographystyle{unsrt}\n\\bibliography{references}');
    expect(change(text, 'citationStyle', 'plain')).toContain('\\bibliographystyle{plain}');
    expect(readSettingsOf(text)?.hasReferences).toBe(true);
  });
});

it('reads lengths as people type them', () => {
  expect(['2,5 cm', '1"', '1 inch', '20mm', '.5in', 'wide', '2'].map(readLength)).toEqual([
    '2.5cm',
    '1in',
    '1in',
    '20mm',
    '.5in',
    null,
    null,
  ]);
});
