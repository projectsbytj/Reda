/** Tests for readingFile.ts, with text that the real Tectonic printed. */

import { describe, expect, it } from 'vitest';
import { ReadingFile } from './readingFile.ts';

const START = `note: Running TeX ...
(main.tex
LaTeX2e <2021-11-15> patch level 1
L3 programming layer <2022-02-24> (article.cls
Document Class: article 2021/10/04 v1.4n Standard LaTeX document class
(size10.clo)) (l3backend-xetex.def)
No file main.aux.
(ts1cmr.fd) `;
const LONG = `${'a long folder name/'.repeat(5)}file`;

/** Returns the open file at the end of a text whose last line is not complete. */
function readingAt(text: string): string | null {
  const reading = new ReadingFile((name) =>
    ['main.tex', 'part', 'two.tex', LONG].includes(name) ? name : null,
  );
  const lines = (START + text).split('\n');
  const rest = lines.pop();
  for (const line of lines) reading.addLine(line);
  return reading.current(rest);
}

describe('ReadingFile', () => {
  it('knows the file that is open', () => {
    expect(readingAt('')).toBe('main.tex');
    expect(readingAt('(part')).toBe('part');
    expect(readingAt('(part [1] [2]\n[3] [4')).toBe('part');
    expect(readingAt('(part) [1] (two.tex')).toBe('two.tex');
    expect(readingAt('(part) [1] (two.tex)\n')).toBe('main.tex');
    expect(readingAt('(part\nhello\nhello (you)\nhel')).toBe('part');
  });

  it('reads around the messages about downloads', () => {
    expect(readingAt('(partnote: downloading tikz.sty\n (tikz.sty')).toBe('part');
    expect(readingAt('(parnote: downloading tikz.sty\nt')).toBe('part');
  });

  it('joins long names, which LaTeX breaks', () => {
    expect(readingAt(`\n(${LONG.slice(0, 78)}\n${LONG.slice(78)}\n`)).toBe(LONG);
  });

  it('ignores the text of a line that is too wide', () => {
    const box = 'Overfull \\hbox (9.0pt too wide) in paragraph at lines 3--4\n';
    expect(readingAt(`(part\n${box}[]\\OT1/cmr/m/n/10 b) some text\n`)).toBe('part');
  });

  it('says nothing when the document prints parentheses of its own', () => {
    expect(readingAt('(part\nsmile :)\n')).toBeNull();
    expect(readingAt('(part\nan (open one\n')).toBeNull();
    expect(readingAt(`(part\n${'(a\n'.repeat(5000)}`)).toBeNull();
  });

  it('starts again with every run of LaTeX, and ends with the last file', () => {
    expect(readingAt('(part\n:)\nnote: Rerunning TeX because ...\n(main.tex (part')).toBe('part');
    expect(readingAt('(part))\nnote: Running xdvipdfmx ...\n')).toBeNull();
  });
});
