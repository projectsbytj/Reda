import { describe, expect, it } from 'vitest';
import { chapterHeading, chapterText, findChapterPlaces, includeChapter } from './chapters.ts';
import { applyTextChanges } from './fileLinks.ts';

const doc = (body: string, settings = '') =>
  `\\documentclass{article}\n${settings}\\begin{document}\n${body}\n\\end{document}\n`;

const placesOf = (text: string, heading: 'chapter' | 'section' = 'section') =>
  findChapterPlaces(text, heading, (name) => (name === 'ch/methods' ? 'Methods' : null))!;

/** Adds a file at a place, or at the suggested one, and returns the new text. */
function add(text: string, label?: string, heading: 'chapter' | 'section' = 'section'): string {
  const { places, suggested, command } = placesOf(text, heading);
  const place = label ? places.find((other) => other.label === label) : places[suggested];
  return applyTextChanges(text, includeChapter(text, place!.at, command, 'chapters/new'));
}

describe('findChapterPlaces', () => {
  it('lists headings and included files, and suggests the place before the references', () => {
    const text = doc(
      String.raw`\maketitle
\section{Introduction}\label{sec:intro}
Text.
\begin{table}
  \input{numbers}
\end{table}
\input{ch/methods} % ready
A sentence with \input{word} in it.
\input{ch/results}

\clearpage
\bibliographystyle{plain}
\bibliography{refs}
\appendix
\section{\textbf{Data} sheets}`,
    );
    const { places, suggested } = placesOf(text);
    expect(places.map(({ label }) => label)).toEqual([
      'Before “Introduction”',
      'After “Introduction”',
      'After “Methods” (ch/methods)',
      'After ch/results, before the references',
      'Before “Data sheets”',
      'After “Data sheets”, at the end',
    ]);
    expect(suggested).toBe(3);
    expect(add(text)).toBe(
      text.replace('\\input{ch/results}\n', '\\input{ch/results}\n\\input{chapters/new}\n'),
    );
    expect(add(text, 'After “Introduction”')).toContain(
      '\\end{table}\n\n\\input{chapters/new}\n\\input{ch/methods}',
    );
  });

  it('has a place in an empty document, and in one line', () => {
    expect(add(doc(''))).toBe(doc('').replace('nt}\n\n', 'nt}\n\n\\input{chapters/new}\n\n'));
    expect(add('\\begin{document}Hi\\end{document}')).toBe(
      '\\begin{document}Hi\n\n\\input{chapters/new}\n\\end{document}',
    );
    expect(findChapterPlaces('\\input{all}', 'section', () => null)).toBeNull();
  });

  it('puts a chapter only between chapters', () => {
    const text = doc(
      '\\chapter{One}\n\\section{Part}\n\\chapter*{Two}\n\\begin{appendices}\n\\end{appendices}',
    );
    expect(placesOf(text, 'chapter').places.map(({ label }) => label)).toEqual([
      'Before “One”',
      'After “One”',
      'After “Two”, before the appendix',
    ]);
  });

  it('follows \\include, and adds the file to \\includeonly', () => {
    const text = doc('\\include{ch/one}\n\\include{ch/two}', '\\includeonly{ch/two}\n');
    expect(add(text)).toBe(
      doc(
        '\\include{ch/one}\n\\include{ch/two}\n\\include{chapters/new}',
        '\\includeonly{chapters/new,ch/two}\n',
      ),
    );
  });
});

describe('chapterHeading', () => {
  it.each([
    ['report', '', 'chapter'],
    ['article', '', 'section'],
    ['uni-thesis', '', 'chapter'],
    ['uni-thesis', '\\section{A}', 'section'],
    ['unknown', '\\chapter{A}', 'chapter'],
    ['letter', '', null],
  ])('chooses for %s with "%s"', (name, part, expected) => {
    expect(chapterHeading(`\\documentclass[a4paper]{${name}}`, [part])).toBe(expected);
  });
});

describe('chapterText', () => {
  it('writes a title that LaTeX prints as it was typed', () => {
    expect(chapterText(' 50 % of "steel" &\n{σ} ', 'chapter', '')).toBe(
      "\\chapter{50 \\% of ``steel'' \\& \\{$\\sigma$\\}}\n\n",
    );
  });
});
