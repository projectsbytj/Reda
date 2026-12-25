/**
 * Tests the warnings about a glossary, symbol list or index that is not in the PDF. The logs
 * here are short; samples.test.ts uses real ones.
 */

import { describe, expect, it } from 'vitest';
import { findEmptyLists } from './emptyLists.ts';
import { locateFix } from './fixes.ts';

const sourcesOf = (texts: string[]) => texts.map((text, index) => ({ file: `${index}.tex`, text }));

/** The warnings for a document, with a log that names packages and missing files. */
const warnings = (log: string, ...texts: string[]) => findEmptyLists(log, sourcesOf(texts));

/** The document after a click on the button; null if there is no button. */
function fixed(log: string, ...texts: string[]): string | null {
  const [warning] = warnings(log, ...texts);
  const text = sourcesOf(texts).find(({ file }) => file === warning?.file)?.text ?? '';
  const edit = warning?.fix && locateFix(text, warning.fix);
  if (!edit) return null;
  return edit.changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );
}

const GLOSSARIES = '(glossaries.sty)\nNo file my paper.gls.\n';
const START = '\\usepackage{glossaries}\n\\makeglossaries\n';

describe('findEmptyLists', () => {
  it('needs the package, the command and the missing file', () => {
    const text = '\\printindex';
    expect(warnings('(makeidx.sty)\nNo file a.ind.\n', text)).toHaveLength(1);
    expect(warnings('(makeidx.sty) (a.ind)\n', text)).toEqual([]);
    expect(warnings('No file a.ind.\n', text)).toEqual([]);
    expect(warnings('(makeidx.sty)\nNo file a.ind.\n', '% \\printindex')).toEqual([]);
  });

  it('finds the command in an included file', () => {
    expect(warnings(GLOSSARIES, '\\input{1}', 'Text\n\\printglossary')).toMatchObject([
      { file: '1.tex', line: 2, raw: 'No file my paper.gls.' },
    ]);
  });

  it('trusts a glossary that the user has sorted, even if one part has no entries', () => {
    const log = '(glossaries.sty)\n(my paper.gls)\nNo file my paper.acr.\n';
    expect(warnings(log, `${START}\\printglossaries`)).toEqual([]);
  });

  it('knows glossaries with an ending of their own', () => {
    const text = `${START}\\newglossary[nlg]{units}{not}{ntn}{Units}\n\\printglossary[type=units]`;
    expect(warnings('(glossaries.sty)\nNo file a.not.\n', text)).toHaveLength(1);
  });

  it('tells the index of makeidx from the one of glossaries', () => {
    const missing = 'No file a.ind.\n';
    const titles = (log: string) => warnings(log, '\\printindex').map(({ title }) => title);
    expect(titles(`(glossaries.sty)\n${missing}`)).toEqual(['The glossary is not in the PDF']);
    expect(titles(`(glossaries.sty) (makeidx.sty)\n${missing}`)).toEqual([
      'The index is not in the PDF',
    ]);
  });
});

describe('Let LaTeX sort the glossary', () => {
  it('changes all uses and keeps their options', () => {
    expect(
      fixed(
        GLOSSARIES,
        `\\usepackage[acronym, automake, toc]{glossaries}\n\\makeglossaries\n\\printglossary[title=A]\n\\printglossary\n\\printacronyms\n\\printsymbols[style=long]\n% \\printglossary`,
      ),
    ).toBe(
      `\\usepackage[acronym, toc]{glossaries}\n\\makenoidxglossaries\n\\printnoidxglossary[title=A]\n\\printnoidxglossary\n\\printnoidxglossary[type=\\acronymtype]\n\\printnoidxglossary[type=symbols,style=long]\n% \\printglossary`,
    );
  });

  it.each([
    ['[automake]', ''],
    ['[toc,automake=true]', '[toc]'],
    ['[\n  toc,\n  automake\n]', '[\n  toc\n]'],
    ['[\n  automake, % a\n  toc\n]', '[\n   % a\n  toc\n]'],
    ['[\n  automake,\n  toc\n]', '[\n  toc\n]'],
    ['[\n  toc, % a\n  automake % b\n]', '[\n  toc, % a % b\n]'],
  ])('removes the option automake from %j, which would be an error', (before, after) => {
    const rest = '{glossaries}\n\\makenoidxglossaries\n';
    expect(fixed(GLOSSARIES, `\\usepackage${before}${rest}\\printglossary`)).toBe(
      `\\usepackage${after}${rest}\\printnoidxglossary`,
    );
  });

  it('adds the command that was never there', () => {
    expect(fixed(GLOSSARIES, '\\usepackage{glossaries}\n\\printglossaries')).toBe(
      '\\usepackage{glossaries}\n\\makenoidxglossaries\n\\printnoidxglossaries',
    );
  });

  it('offers no button when a replacement would not be complete', () => {
    // Ctrl+Z works in one file, so two files are only explained.
    expect(fixed(GLOSSARIES, START, '\\printglossary')).toBeNull();
    expect(fixed(GLOSSARIES, `${START}\\newcommand{\\lists}{\\printglossary}\\lists`)).toBeNull();
    expect(
      fixed(GLOSSARIES, '\\usepackage[record]{glossaries-extra}\n\\makeglossaries\\printglossary'),
    ).toBeNull();
    expect(
      fixed(GLOSSARIES, '\\usepackage{glossaries}\\makeglossaries[main]\\printglossary'),
    ).toBeNull();
  });
});
