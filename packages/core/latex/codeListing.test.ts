/** Tests for program code from a file: reading the command, inserting it and changing it. */

import { describe, expect, it } from 'vitest';
import {
  addListingCaption,
  canChangePdf,
  hasWideCharacters,
  insertListing,
  languageOf,
  listedFiles,
  listingLines,
  prepareListings,
  setListingFile,
  setListingLines,
} from './codeListing.ts';
import { protectBrackets, type ListingNode } from './listing.ts';
import { scanLatex } from './scanLatex.ts';
import { insertReference } from './references.ts';
import { findTargets, type Target } from './targets.ts';
import { replaceVisible, toggleStyle, type TextEdit } from './visualEdits.ts';

/** Applies an edit and marks the cursor with "|". */
function apply(text: string, edit: TextEdit | null, showCursor = false): string {
  if (!edit) return 'nothing';
  let result = '';
  let at = 0;
  for (const { from, to, insert } of edit.changes) {
    expect(from).toBeGreaterThanOrEqual(at);
    result += text.slice(at, from) + insert;
    at = to;
  }
  result += text.slice(at);
  if (!showCursor || edit.cursor === undefined) return result;
  return `${result.slice(0, edit.cursor)}|${result.slice(edit.cursor)}`;
}

/** The only listing of a text. */
function listingIn(text: string): ListingNode | null {
  const found = scanLatex(text).find((node) => node.kind === 'listing');
  return found?.kind === 'listing' ? found : null;
}

describe('reading a listing', () => {
  it('finds the file, the caption and the lines', () => {
    const text =
      'Text.\n\n\\lstinputlisting[language=Matlab, caption={The \\textbf{beam}, bent}, label=lst:b,\n  firstline=3, lastline=9, firstnumber=3]{code/beam.m}\n';
    const node = listingIn(text)!;
    expect(text.slice(node.path.from, node.path.to)).toBe('code/beam.m');
    expect(text.slice(node.caption!.from, node.caption!.to)).toBe('The \\textbf{beam}, bent');
    expect(listingLines(node)).toEqual({ first: 3, last: 9 });
    expect(node.isBelow).toBe(false);
    // The caption is normal text, with formatting.
    expect(scanLatex(text).some(({ kind }) => kind === 'style')).toBe(true);
  });

  it.each([
    ['a listing without options', '\\lstinputlisting{a.m}'],
    ['a space before the options', '\\lstinputlisting [caption=Code]\n{a.m}'],
    ['a look of its own', '\\lstinputlisting[style=mine, frame=none, basicstyle=\\tiny]{a.m}'],
  ])('shows %s', (_name, text) => {
    expect(listingIn(text)).not.toBeNull();
  });

  it.each([
    ['text beside it', 'See \\lstinputlisting{a.m}'],
    ['a line range that LaTeX calculates', '\\lstinputlisting[linerange={1-3,7-9}]{a.m}'],
    ['numbers that go on', '\\lstinputlisting[firstnumber=last]{a.m}'],
    ['commands in the code', '\\lstinputlisting[escapechar=!]{a.m}'],
    ['a short caption', '\\lstinputlisting[caption={[Short]Long}]{a.m}'],
    ['a comment', '\\lstinputlisting[caption=A, % why\nlabel=b]{a.m}'],
    ['a file that only LaTeX knows', '\\lstinputlisting{\\folder/a.m}'],
    ['the same option twice', '\\lstinputlisting[label=a, label=b]{a.m}'],
  ])('leaves %s as code', (_name, text) => {
    expect(listingIn(text)).toBeNull();
    expect(scanLatex(text).some(({ kind }) => kind === 'chip')).toBe(true);
  });
});

describe('editing the caption', () => {
  const type = (text: string, at: string, typed: string) => {
    const position = text.indexOf(at) + at.length;
    const edit = replaceVisible(text, scanLatex(text), { from: position, to: position }, typed);
    return apply(text, edit, true);
  };

  it('adds braces to a caption without any', () => {
    expect(type('\\lstinputlisting[caption=Beam, label=a]{a.m}', 'Beam', ', x')).toBe(
      '\\lstinputlisting[caption={Beam, x|}, label=a]{a.m}',
    );
  });

  it('keeps brackets from ending the options', () => {
    expect(type('\\lstinputlisting[caption={Beam}]{a.m}', 'Beam', ']')).toBe(
      '\\lstinputlisting[caption={Beam{]}|}]{a.m}',
    );
    expect(protectBrackets('see \\cite[p. 2]{x} [1] {[}a{]}')).toBe(
      'see {\\cite[p. 2]{x}} {[}1{]} {[}a{]}',
    );
  });

  it('makes a word bold in a caption without braces', () => {
    const text = '\\lstinputlisting[caption=Beam]{a.m}';
    const from = text.indexOf('Beam');
    const edit = toggleStyle(text, scanLatex(text), { from, to: from + 4 }, 'bold');
    expect(apply(text, edit)).toBe('\\lstinputlisting[caption={\\textbf{Beam}}]{a.m}');
  });
});

describe('insertListing', () => {
  const file = (path: string, isWide = false) => ({ path, hasWideCharacters: isWide });
  const head = '\\documentclass{article}\n';

  it('adds the command, the package and the settings', () => {
    const text = `${head}\\begin{document}\nText.\n\\end{document}\n`;
    const edit = insertListing(text, scanLatex(text), { from: 45, to: 45 }, file('code/Beam_2.m'));
    const result = apply(text, edit, true);
    expect(result).toContain(
      '\nText.\n\n\\lstinputlisting[language=Matlab, caption={|}, label=lst:Beam_2]{code/Beam_2.m}\n\\end',
    );
    expect(result).toMatch(/\\documentclass\{article\}\n\\usepackage\{listings\}\n\\lstset\{basic/);
    expect(result).not.toContain('SelectCharTable');
  });

  it('keeps the settings of the user', () => {
    const own = `${head}\\usepackage{xcolor, listings} % code\n\\lstset{numbers=none}\n`;
    const text = `${own}\\begin{document}\n\\end{document}\n`;
    const edit = insertListing(text, [...scanLatex(text)], { from: 99, to: 99 }, file('a.jl'));
    expect(apply(text, edit)).toBe(
      `${own}\\begin{document}\n\n\\lstinputlisting[caption={}, label=lst:a]{a.jl}\n\\end{document}\n`,
    );
  });

  it('adds what special characters need above the settings of the user', () => {
    const settings = `${head}\\usepackage{listings} % code\n\\lstset{literate={a}{b}1}\n`;
    const change = prepareListings(settings, { needsWide: true })!;
    const result = apply(settings, { changes: [change] });
    expect(result.indexOf('SelectCharTable')).toBeLessThan(result.indexOf('{a}{b}1'));
    expect(result).toContain('\\usepackage{listings} % code\n%');
    expect(result).toContain('{σ}{{\\ensuremath{\\sigma}}}1');
    expect(result).not.toContain('basicstyle');
    expect(prepareListings(result, { needsWide: true })).toBeNull();
  });

  it('does not change the look of code that is there already', () => {
    const settings = `${head}\\usepackage{listings}\n`;
    expect(prepareListings(settings, { needsWide: false, hasCode: true })).toBeNull();
    expect(prepareListings(settings, { needsWide: false })!.insert).toContain('basicstyle');
  });

  it('changes nothing else in an included file, and finds a free label', () => {
    const text = '\\section{Code}\n\nSee \\ref{lst:a}.';
    const edit = insertListing(
      text,
      scanLatex(text),
      { from: text.length, to: text.length },
      file('code/a.ino'),
      (label) => label === 'lst:a-2',
    );
    expect(apply(text, edit)).toBe(
      `${text}\n\n\\lstinputlisting[language=C++, caption={}, label=lst:a-3]{code/a.ino}\n`,
    );
  });

  it('knows which characters and languages need help', () => {
    expect(hasWideCharacters('% 20 °C, 3 µm, é')).toBe(false);
    expect(hasWideCharacters('% 5 kΩ – ok')).toBe(true);
    expect(['x.PY', 'x.ino', 'x.ts', 'x'].map(languageOf)).toEqual(['Python', 'C++', null, null]);
  });
});

describe('changing a listing', () => {
  const change = (text: string, edit: (node: ListingNode) => TextEdit | null) =>
    apply(text, edit(listingIn(text)!), true);

  it('chooses lines and shows all of them again', () => {
    const text = '\\lstinputlisting[language=C, caption={A}, frame=none]{a.c}';
    const some = change(text, (node) => setListingLines(text, node, { first: 4, last: 9 }));
    expect(some).toBe(
      '\\lstinputlisting[language=C, caption={A}, frame=none, firstline=4, lastline=9, firstnumber=4]{a.c}',
    );
    const start = change(some, (node) => setListingLines(some, node, { first: 1, last: 7 }));
    expect(start).toBe('\\lstinputlisting[language=C, caption={A}, frame=none, lastline=7]{a.c}');
    expect(change(some, (node) => setListingLines(some, node, null))).toBe(text);
    expect(setListingLines(text, listingIn(text)!, null)).toBeNull();
  });

  it('works without options, and with one on every line', () => {
    const bare = '\\lstinputlisting{a.c}';
    const some = change(bare, (node) => setListingLines(bare, node, { first: 1, last: 7 }));
    expect(some).toBe('\\lstinputlisting[lastline=7]{a.c}');
    expect(change(some, (node) => setListingLines(some, node, null))).toBe(bare);
    const other = change(some, (node) => setListingLines(some, node, { first: 7, last: 7 }));
    expect(other).toBe('\\lstinputlisting[lastline=7, firstline=7, firstnumber=7]{a.c}');
    const lines = '\\lstinputlisting[\n  language=C,\n  frame=none\n]{a.c}';
    expect(change(lines, (node) => setListingLines(lines, node, { first: 1, last: 7 }))).toBe(
      '\\lstinputlisting[\n  language=C,\n  frame=none,\n  lastline=7\n]{a.c}',
    );
  });

  it('shows another file with its language', () => {
    const text = '\\lstinputlisting[language=C, firstline=2, firstnumber=2, label=x]{a.c}';
    expect(change(text, (node) => setListingFile(text, node, 'code/b.lua'))).toBe(
      '\\lstinputlisting[language={[5.3]Lua}, label=x]{code/b.lua}',
    );
    expect(change(text, (node) => setListingFile(text, node, 'code/b.ts'))).toBe(
      '\\lstinputlisting[label=x]{code/b.ts}',
    );
    const own = '\\lstinputlisting[language=Octave]{a.m}';
    expect(change(own, (node) => setListingFile(own, node, 'b.m'))).toBe(
      '\\lstinputlisting[language=Octave]{b.m}',
    );
  });

  it('adds a caption', () => {
    const bare = '\\lstinputlisting{a.c}';
    expect(change(bare, (node) => addListingCaption(bare, node))).toBe(
      '\\lstinputlisting[caption={|}]{a.c}',
    );
    const text = '\\lstinputlisting[language=C]{a.c}';
    expect(change(text, (node) => addListingCaption(text, node))).toBe(
      '\\lstinputlisting[language=C, caption={|}]{a.c}',
    );
  });
});

describe('references to code', () => {
  it('finds listings with a caption, also those in the document', () => {
    const text = [
      '\\lstinputlisting[caption={A}, label={lst:a}]{a.m}',
      '\\begin{lstlisting}[caption={[Short]B}]\nx\n\\end{lstlisting}',
      '\\lstinputlisting[label=lst:c]{a.m}',
      '\\lstinputlisting[caption={}, label=lst:d]{a.m}',
    ].join('\n\n');
    const targets = findTargets(text) as Target[];
    expect(
      targets.map(({ kind, title, labels, isNumbered }) => [kind, title, labels, isNumbered]),
    ).toEqual([
      ['listing', 'A', ['lst:a'], true],
      ['listing', 'B', [], true],
      ['listing', '', ['lst:d'], false],
    ]);
  });

  it('gives a listing its label as an option', () => {
    const text = 'See \n\n\\lstinputlisting[caption=Bent beam, frame=none]{a.m}';
    const [target] = findTargets(text) as Target[];
    const edit = insertReference(text, { from: 4, to: 4 }, target!, () => false, false);
    expect(apply(text, edit)).toBe(
      'See Listing~\\ref{lst:bent-beam}\n\n\\lstinputlisting[caption=Bent beam, frame=none, label=lst:bent-beam]{a.m}',
    );
  });

  it('knows which files can change the PDF', () => {
    const texts = ['\\lstinputlisting{code/a.m}'];
    expect(canChangePdf(texts, 'report/code/a.m')).toBe(true);
    expect(canChangePdf(texts, 'src/b.m')).toBe(false);
    expect(canChangePdf(texts, 'data.csv')).toBe(true);
    expect(canChangePdf(texts, 'numbers.txt')).toBe(true);
  });

  it('lists the files with code', () => {
    const text =
      '\\lstinputlisting[language={[5.3]Lua}]{code/a.lua}\n% \\lstinputlisting{no.m}\n\\inputminted{python}{b.py} \\lstinputlisting{\\x}';
    expect(listedFiles(text).map(({ path, language }) => [path, language])).toEqual([
      ['code/a.lua', '[5.3]Lua'],
      ['b.py', null],
    ]);
  });
});
