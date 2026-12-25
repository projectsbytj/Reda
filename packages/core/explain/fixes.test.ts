/**
 * Tests for fixes that change more than one replacement on one line, and for the searches
 * that make them.
 */

import { describe, expect, it } from 'vitest';
import type { QuickFix } from '../diagnostics/diagnostic.ts';
import { locateFix } from './fixes.ts';
import { PLACES, type PlaceName } from './places.ts';

/** Applies a fix to a text. */
function apply(text: string, fix: QuickFix | undefined): string | null {
  const edit = fix && locateFix(text, fix);
  if (!edit) return null;
  return edit.changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );
}

/** Finds the place of a problem in a document of one file, or of several. */
function find(
  name: PlaceName,
  texts: string | string[],
  values: Record<string, string> = {},
  line: number | null = null,
) {
  const sources = [texts].flat().map((text, index) => ({ file: `${index}.tex`, text }));
  return PLACES[name]({ sources, file: '0.tex', line, values });
}

/** Applies the fix for a problem in a document of one file. */
const fixed = (
  name: PlaceName,
  text: string,
  values: Record<string, string> = {},
  line: number | null = null,
) => apply(text, find(name, text, values, line)?.fix);

describe('locateFix', () => {
  const fix: QuickFix = { label: '', line: 3, find: 'aa', replace: 'aba' };

  it('takes the nearest place and changes only what is different', () => {
    expect(locateFix('aa\n\n\naa aa\n', fix)).toEqual({
      changes: [{ from: 6, to: 6, insert: 'b' }],
      cursor: 8,
    });
    expect(locateFix('bb', fix)).toBeNull();
  });

  it('changes several places, also equal ones on one line, or none', () => {
    const more = [
      { line: 3, find: 'aa', replace: 'cc' },
      { line: 1, find: 'x\ny', replace: '' },
    ];
    expect(apply('x\ny\naa aa', { ...fix, more })).toBe('\naba cc');
    expect(locateFix('x\ny\naa aa', { ...fix, more })?.cursor).toBe(4);
    expect(apply('x\ny\naa', { ...fix, more })).toBeNull();
  });
});

describe('Use BibTeX instead', () => {
  it.each([
    ['\\usepackage{biblatex}', '\\usepackage[backend=bibtex]{biblatex}'],
    ['\\RequirePackage {biblatex}', '\\RequirePackage[backend=bibtex] {biblatex}'],
    ['\\usepackage[]{biblatex}', '\\usepackage[backend=bibtex]{biblatex}'],
    ['\\usepackage[style=ieee]{biblatex}', '\\usepackage[backend=bibtex,style=ieee]{biblatex}'],
    [
      '\\usepackage[backend=biber,style=apa]{biblatex}',
      '\\usepackage[backend=bibtex,style=apa]{biblatex}',
    ],
    [
      '\\usepackage[\n  style=ieee,\n  % the engine\n  backend = biber, % new\n]{biblatex}',
      '\\usepackage[\n  style=ieee,\n  % the engine\n  backend=bibtex, % new\n]{biblatex}',
    ],
    [
      '\\usepackage[% backend=biber\n  style=ieee]{biblatex}',
      '\\usepackage[backend=bibtex,% backend=biber\n  style=ieee]{biblatex}',
    ],
    [
      '\\usepackage{csquotes,biblatex}',
      '\\PassOptionsToPackage{backend=bibtex}{biblatex}\n\\usepackage{csquotes,biblatex}',
    ],
    [
      '% \\usepackage{biblatex}\n\\usepackage{biblatex}',
      '% \\usepackage{biblatex}\n\\usepackage[backend=bibtex]{biblatex}',
    ],
  ])('changes %j', (before, after) => {
    expect(fixed('biblatex', before)).toBe(after);
  });

  it('finds the line in an included file', () => {
    expect(find('biblatex', ['\\input{1}', '\n\\usepackage{biblatex}'])).toMatchObject({
      file: '1.tex',
      line: 2,
    });
  });

  it('has nothing to change when a class loads the package, or when it uses BibTeX', () => {
    expect(find('biblatex', '\\documentclass{thesis}')).toEqual({});
    expect(find('biblatex', '\\usepackage[backend=bibtex]{biblatex}')?.fix).toBeUndefined();
  });
});

describe('Remove it: settings of pdfLaTeX', () => {
  /** Removes a setting from a document that has it on the first line. */
  const removed = (text: string, command: string) => fixed('pdftex-line', text, { command }, 1);

  it.each([
    ['\\pdfminorversion=7\nText', 'Text'],
    ['  \\pdfminorversion 7\nText', 'Text'],
    ['\\pdfminorversion=7 % for the journal\nText', '% for the journal\nText'],
    ['\\pdfminorversion=7\\relax\nText', 'Text'],
    ['\\global\\pdfminorversion = 7', ''],
    ['\\pdfminorversion=7 \\pdfcompresslevel=9\n', '\\pdfcompresslevel=9\n'],
    ['\\pdfcompresslevel=9 \\pdfminorversion=7\n', '\\pdfcompresslevel=9 \n'],
    ['\\ifpdf\\pdfminorversion=7\\fi\n', '\\ifpdf\\fi\n'],
    ['\\ifdefined\\pdfminorversion\\pdfminorversion=7\\fi\n', null],
    // Here the number is compared, not set.
    ['\\ifnum\\pdfminorversion=7 a\\fi\n', null],
    ['\\edef\\old{\\the\\pdfminorversion}\n', null],
    ['\\pdfminorversion=\\version\n', null],
    ['% \\pdfminorversion=7\n\\pdfminorversion=5\n', '% \\pdfminorversion=7\n'],
    ['\\newcommand{\\setup}{%\n  \\pdfminorversion=7\n}\n', '\\newcommand{\\setup}{%\n}\n'],
  ])('%j', (before, after) => {
    expect(removed(before, 'pdfminorversion')).toBe(after);
  });

  it.each([
    ['pdfinfo', '\\pdfinfo{\n  /Title (A {b})\n}\nText', 'Text'],
    ['pdfhorigin', '\\pdfhorigin=1.5 true in\nText', 'Text'],
    ['pdfglyphtounicode', '\\pdfglyphtounicode{f}{0066} Text', 'Text'],
    ['pdfglyphtounicode', '\\input glyphtounicode\nText', 'Text'],
    ['pdfglyphtounicode', '\\input{glyphtounicode.tex}\nText', 'Text'],
    ['pdfliteral', '\\pdfliteral{q}Text', null],
  ])('%s in %j', (command, before, after) => {
    expect(removed(before, command)).toBe(after);
  });

  it('finds the line in an included file', () => {
    const texts = ['\\input{1}\n', '\n\\pdfminorversion=7\n'];
    const place = find('pdftex-line', texts, { command: 'pdfminorversion' }, 1);
    expect(place).toMatchObject({ file: '1.tex', line: 2 });
  });
});

describe('Remove it: settings for a newer LaTeX', () => {
  it('removes all lines of the command', () => {
    expect(
      fixed('document-metadata', '\\DocumentMetadata{\n  a={b}, % }\n}\n\\documentclass{article}'),
    ).toBe('\\documentclass{article}');
  });
});

describe('Remove the option', () => {
  it.each([
    ['\\usepackage[pdftex]{hyperref}', '\\usepackage{hyperref}'],
    ['\\documentclass[11pt,pdftex]{article}', '\\documentclass[11pt]{article}'],
  ])('%s', (before, after) => {
    expect(fixed('pdftex-option', before)).toBe(after);
  });

  it('does not fit without the option', () => {
    expect(find('pdftex-option', '\\usepackage{graphicx}')).toBeNull();
  });
});

describe('Use the default font', () => {
  it.each([
    ['\\setmainfont{Arno}\nText', 'Text'],
    ['\\setmainfont[Scale=2]{Arno}[\n  Ligatures=TeX\n]\nText', 'Text'],
    ['\\setsansfont{Arno.otf}[Path=fonts/]\nText', 'Text'],
    ['\\setmainfont{Times}\n\\setmonofont{Times}[BoldFont={Arno}]\n', '\\setmainfont{Times}\n'],
    ['% \\setmainfont{Arno}\n\\setmainfont{Arno}\n', '% \\setmainfont{Arno}\n'],
    // Without this line, \head would not exist.
    ['\\newfontfamily\\head{Arno}\n', null],
    ['\\setmainfont{Arno Pro}\n', null],
  ])('%j', (before, after) => {
    expect(fixed('font', before, { font: 'Arno' })).toBe(after);
  });
});

describe('Add the package url', () => {
  it('goes into the main document, also when natbib is in another file', () => {
    const texts = ['\\documentclass[a4paper]{article} % a\n\\input{1}\n', '\\usepackage{natbib}'];
    const place = find('link-in-references', texts);
    expect(place).toMatchObject({ file: '0.tex', line: 1 });
    expect(apply(texts[0]!, place?.fix)).toBe(
      '\\documentclass[a4paper]{article} % a\n\\usepackage{url}\n\\input{1}\n',
    );
  });

  it('does not fit when the package is already there', () => {
    const start = '\\documentclass{article}\n';
    expect(find('link-in-references', `${start}\\usepackage{hyperref}`)).toBeNull();
    expect(find('link-in-references', [start, '\\usepackage{a,url}'])).toBeNull();
  });
});
