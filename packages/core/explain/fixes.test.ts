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
