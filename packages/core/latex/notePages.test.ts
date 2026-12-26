/** Tests how the notes get into the text for a PDF with notes. e2e/notesPdf has the real compiler. */

import { describe, expect, it } from 'vitest';
import { DEFAULT_FONTS } from './characters.ts';
import { writeNote } from './noteFormat.ts';
import { printText, withPrintedNotes } from './notePages.ts';

const R = String.raw;
const document = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;
const note = (quote: string | null, text = 'Why?') =>
  writeNote({ author: 'You', quote, place: 1, text, answers: [] });

/** Returns the document with its marks, and the code of the notes. */
function print(files: Record<string, string>, isSimple = false) {
  const sources = Object.entries(files).map(([file, text]) => ({ file, text }));
  const find = (names: readonly string[]) => names.find((name) => name in files) ?? null;
  const { text, count } = withPrintedNotes(sources, find, isSimple)!;
  const begin = text.indexOf('\\begin{document}');
  return {
    body: text.slice(begin).replace(/% (?:Note by|\|).*\n/g, ''),
    code: text.slice(0, begin),
    count,
  };
}
const bodyOf = (body: string) => print({ 'main.tex': document(body) }).body;

describe('the marks', () => {
  it.each([
    [
      'a paragraph',
      `${note('big beam')}The big beam bends.`,
      R`The \redatextmark{1}{s}big beam\redatextmark{1}{e} bends.`,
    ],
    ['a whole paragraph', `${note(null)}The beam.`, R`\redatextmark{1}{s}The beam.`],
    [
      'a heading',
      `${note('big')}\\section{A big one}`,
      R`\section[{A big one}]{A \redatextmark{1}{s}big\redatextmark{1}{e} one}`,
    ],
    [
      'a heading with a short form',
      `${note('big')}\\section[B]{A big one}`,
      R`\section[B]{A \redatextmark{1}{s}big\redatextmark{1}{e} one}`,
    ],
    [
      'a heading without a number',
      `${note('big')}\\section*{A big one}`,
      R`\section*{A \redatextmark{1}{s}big\redatextmark{1}{e} one}`,
    ],
    [
      'a list item',
      `\\begin{itemize}\n${note(null)}\\item One\n\\end{itemize}`,
      `\\begin{itemize}\n\\item \\redatextmark{1}{s}One\n\\end{itemize}`,
    ],
    [
      'a formula in the text',
      `${note('of $a = b$ and')}Think of $a = b$ and c.`,
      R`Think \redatextmark{1}{s}of $a = b$ and\redatextmark{1}{e} c.`,
    ],
    [
      'a part of a formula',
      `${note('a =')}Think of $a = b$.`,
      R`Think of \redatextmark{1}{s}$a = b$\redatextmark{1}{e}.`,
    ],
    ['an equation', `${note('a = b')}\\[ a = b \\]`, R`\[\redapartmark{1}{s} a = b \]`],
    [
      'a listing',
      `${note('x')}\\begin{verbatim}\nx\n\\end{verbatim}`,
      '\\redapartmark{1}{s}\\begin{verbatim}\nx\n\\end{verbatim}',
    ],
    [
      'a cell',
      `${note('two')}\\begin{tabular}{ll}\n  one & two \\\\\n\\end{tabular}`,
      '\\begin{tabular}{ll}\n  one & \\redatextmark{1}{s}two\\redatextmark{1}{e} \\\\\n\\end{tabular}',
    ],
    [
      'a table of numbers',
      `${note('2')}\\begin{tabular}{lS}\n  one & 2 \\\\\n\\end{tabular}`,
      '\\redapartmark{1}{s}\\begin{tabular}{lS}\n  one & 2 \\\\\n\\end{tabular}',
    ],
    [
      'a caption',
      `${note('big')}\\begin{figure}[ht]\n\\includegraphics{a}\n\\caption{A big one}\n\\end{figure}`,
      '\\begin{figure}[ht]\n\\includegraphics{a}\n\\caption[{A big one}]{A \\redatextmark{1}{s}big\\redatextmark{1}{e} one}\n\\end{figure}',
    ],
  ])('are at the words in %s', (_, body, expected) => {
    expect(bodyOf(body)).toBe(document(expected).slice(document('').indexOf('\\begin')));
  });

  it('are missing for words that are gone, and the note says so', () => {
    const { body, code } = print({ 'main.tex': document(`${note('old words')}\n`) });
    expect(body).not.toContain('mark{');
    expect(code).toContain('which has changed since');
  });

  it('are left out in a document in which they do not work', () => {
    const files = { 'main.tex': document(`${note('A')}A \\input{b}`), 'b.tex': `${note('B')}B` };
    const { body, count } = print(files, true);
    expect(body).toBe('\\begin{document}\nA \\input{b}\n\\end{document}\n');
    expect(count).toBe(2);
  });
});

describe('included files', () => {
  it('are written into the text if they have notes, and are counted in the order of the PDF', () => {
    const { body } = print({
      'main.tex': document(`\\input{a}\n\\input{plain}\n\n${note('End')}End.\n\\include{c}`),
      'a.tex': `${note('Aa')}Aa \\input b.tex\n`,
      'b.tex': `${note('Bb')}Bb\\endinput\nnot read`,
      'c.tex': `${note('Cc')}Cc\n`,
      'plain.tex': 'Plain',
    });
    expect(body).toBe(
      R`\begin{document}
\redatextmark{1}{s}Aa\redatextmark{1}{e} \redatextmark{2}{s}Bb\redatextmark{2}{e}


\input{plain}

\redatextmark{3}{s}End\redatextmark{3}{e}.
\clearpage
\redatextmark{4}{s}Cc\redatextmark{4}{e}
\clearpage${' '}
\end{document}
`,
    );
  });

  it('stay out if the document leaves them out, or if they include each other', () => {
    const files = {
      'main.tex':
        '\\documentclass{article}\n\\includeonly{b}\n\\begin{document}\n\\include{a}\n\\input{c}\n\\end{document}\n',
      'a.tex': `${note('Aa')}Aa\n`,
      'c.tex': `${note('Cc')}Cc \\input{c}\n`,
    };
    const { body, count } = print(files);
    expect(body).toContain('\\include{a}\n');
    expect(body).toContain('{e} \\input{c}\n');
    expect(count).toBe(2);
  });
});

describe('the text of a note', () => {
  it('is printed exactly, whatever is in it', () => {
    expect(printText('100% \\par {"q"}', DEFAULT_FONTS)).toBe(
      R`100\symbol{37} \symbol{92}par \symbol{123}\symbol{34}q\symbol{34}\symbol{125}\par `,
    );
    expect(printText('a\n\nb ~ -->', DEFAULT_FONTS)).toBe(
      R`a\par \smallskip b \symbol{126} \symbol{45}\symbol{45}\symbol{62}\par `,
    );
  });

  it('shows a sign for characters that the font does not have, and uses commands for others', () => {
    expect(printText('🙂', DEFAULT_FONTS)).toBe(R`\redachar{128578}\par `);
    expect(printText('₂é', DEFAULT_FONTS)).toBe(R`{$_2$}\redachar{233}\par `);
    expect(printText('漢', DEFAULT_FONTS, true)).toBe(R`漢\par `);
  });

  it('can end a line in a long address', () => {
    expect(printText('https://example.org/a/long/one', DEFAULT_FONTS)).toContain(R`\hskip0pt{}`);
  });

  it('is only started in the margin if it is long', () => {
    const { code } = print({ 'main.tex': document(`${note('A', 'word '.repeat(500))}A`) });
    expect(code).toContain('All of it is on the last page.');
    expect(code).toMatch(/\\redanote\{1\}\{1\}/);
  });
});
