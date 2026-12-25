/**
 * Tests how formatted text from Word, Google Docs, LibreOffice and websites becomes LaTeX.
 */

import { describe, expect, it } from 'vitest';
import { readFonts } from './characters.ts';
import { pasteFormatted, plainCells, readPasteSettings } from './pasteFormatted.ts';
import { GOOGLE_DOCS, LIBRE_OFFICE, readSample, VS_CODE, WEBSITE, WORD } from './pastedSamples.ts';
import { linkAddress, readPasted } from './readPasted.ts';
import { scanLatex } from './scanLatex.ts';

const read = (html: string) => readPasted(readSample(html));

/**
 * Pastes in place of "|", or of the text between two of them.
 *
 * @returns The new text with "|" for the cursor, or null if the text itself is wanted.
 */
function paste(marked: string, html: string, others: string[] = [], plain = '') {
  const from = marked.indexOf('|');
  const last = marked.lastIndexOf('|');
  const text = marked.replaceAll('|', '');
  const selection = { from, to: last > from ? last - 1 : from };
  const pasted = read(html);
  const result = pasteFormatted(text, scanLatex(text), selection, pasted, {
    settings: readPasteSettings([text, ...others]),
    fonts: readFonts(others[0] ?? text),
    plain,
  });
  if (!result) return { text: null, message: null };
  let now = '';
  let at = 0;
  for (const change of result.edit.changes) {
    expect(change.from).toBeGreaterThanOrEqual(at);
    now += text.slice(at, change.from) + change.insert;
    at = change.to;
  }
  now += text.slice(at);
  const { cursor } = result.edit;
  return { text: `${now.slice(0, cursor)}|${now.slice(cursor)}`, message: result.message };
}

const DOCUMENT = '\\documentclass{article}\n\\begin{document}\nHello.\n\n|\n\\end{document}\n';
/** The pasted part of an empty line in an article. */
function body(html: string): string {
  const { text } = paste(DOCUMENT, html);
  return text!.slice(text!.indexOf('Hello.\n\n') + 8, text!.indexOf('\n\\end{document}')).trim();
}
/** Pastes into a file without settings that has only this text. */
const inFile = (marked: string, html: string) => paste(marked, html).text;

describe('text from Word', () => {
  it('keeps everything that LaTeX can say', () => {
    const { text, message } = paste(DOCUMENT, WORD);
    expect(text).toBe(
      String.raw`\documentclass{article}
\usepackage{hyperref}
\hypersetup{hidelinks}
\usepackage{booktabs}
\begin{document}
Hello.

\section{Load \& strength}

The \textbf{steel} beam costs 50\% of \textit{all} costs \_net\_ \{A\}.\footnote{Without \textit{tax}.}

Red x$^{2}$ and \href{https://example.org/a_b?x=1\&y=50\%25}{a site}.

\subsection{List}

\begin{itemize}
  \item First
    \begin{itemize}
      \item Inner
    \end{itemize}
  \item {[}Second]
\end{itemize}

Energy: (TODO: equation E=mc2).

\begin{table}[htbp]
  \centering
  \caption{Loads}
  \label{tab:table-1}
  \medskip
  \begin{tabular}{lr}
    \toprule
    \textbf{Beam} & Load \\
    \midrule
    A\&B & $-$12.5 \\
    \bottomrule
  \end{tabular}
\end{table}

|
\end{document}
`,
    );
    expect(message).toBe(
      '1 comment and 1 picture were not pasted. 1 equation is missing. Its place is marked with TODO.',
    );
  });

  const listItem = (level: number, marker: string, text: string, list = 'l0 lfo1') => {
    const [id, format] = list.split(' ');
    return `<p class=MsoListParagraph style='mso-list:${id} level${level} ${format}'><![if !supportLists]><span style='mso-list:Ignore'>${marker}<span>&nbsp; </span></span><![endif]>${text}</p>`;
  };

  it('reads numbers, letters and levels that are left out', () => {
    expect(
      body(
        listItem(1, '1.', 'A') +
          listItem(2, 'a)', 'B') +
          listItem(4, '(iv)', 'C') +
          listItem(1, '2.', 'D') +
          `<p class=MsoListParagraph>more</p>`,
      ),
    ).toBe(String.raw`\begin{enumerate}
  \item A
    \begin{enumerate}
      \item B
        \begin{enumerate}
          \item C
        \end{enumerate}
    \end{enumerate}
  \item D

    more
\end{enumerate}

|`);
  });

  it('goes on with the numbers after a paragraph, but not for a copied part', () => {
    const paragraph = '<p class=MsoNormal>Between</p>';
    expect(body(listItem(1, '1.', 'A') + paragraph + listItem(1, '2.', 'B'))).toContain(
      'Between\n\n\\begin{enumerate}\n  \\setcounter{enumi}{1}\n  \\item B',
    );
    expect(body(listItem(1, '5.', 'E') + listItem(1, '6.', 'F'))).toBe(
      '\\begin{enumerate}\n  \\item E\n  \\item F\n\\end{enumerate}\n\n|',
    );
  });

  it('keeps two lists apart', () => {
    const code = body(listItem(1, '·', 'A') + listItem(1, '·', 'B', 'l1 lfo2'));
    expect(code.match(/\\begin\{itemize\}/g)).toHaveLength(2);
  });

  it('leaves out deleted text and the table of contents, and says so', () => {
    const { text, message } = paste(
      DOCUMENT,
      `<p class=MsoToc1><a href="#_Toc1">Intro 3</a></p><p class=MsoToc2>More 4</p>
       <p class=MsoNormal>New <del cite="mailto:x" datetime="2026-12-25T10:00">old</del><ins datetime="2026">text</ins> <s>no</s></p>`,
    );
    expect(text).toContain('\n\nNew text no|\n');
    expect(message).toBe(
      '1 table of contents and 1 deleted passage were not pasted. Crossed-out text was pasted without the line.',
    );
  });

  it('marks an equation of an older Word', () => {
    expect(
      body(
        `<p class=MsoNormal>So <!--[if gte vml 1]><v:shape/><![endif]--><![if !vml]><img width=50 height=20><![endif]><!--[if gte mso 9]><xml><o:OLEObject ProgID="Equation.DSMT4"/></xml><![endif]--> is.</p>`,
      ),
    ).toBe('So (TODO: equation) is.|');
  });

  it('counts a note whose text was not copied', () => {
    const { message } = paste(DOCUMENT, '<p class=MsoNormal>A<a href="#_ftn1">[1]</a></p>');
    expect(message).toBe('1 footnote was not pasted.');
  });
});

describe('text from other programs', () => {
  it('reads Google Docs', () => {
    expect(body(GOOGLE_DOCS)).toBe(
      String.raw`\subsection{Method}

We used \textbf{two \textit{rigs}}, see \href{https://docs.example.com/}{here}.

\begin{enumerate}
  \item one
    \begin{enumerate}
      \item inner
    \end{enumerate}
  \item two
\end{enumerate}

H$_{2}$O ${'``'}wet'' –|`.replace('\\subsection', '\\section'),
    );
  });

  it('reads LibreOffice', () => {
    expect(body(LIBRE_OFFICE)).toBe(String.raw`\section{Results}

It is \textbf{very} \underline{good}\footnote{Mostly.}.

\begin{itemize}
  \item one
    \begin{itemize}
      \item two
    \end{itemize}
\end{itemize}

|`);
  });

  it('reads websites, and takes formulas only if they are harmless', () => {
    expect(body(WEBSITE)).toBe(String.raw`\section{Energy}

Use \texttt{-\/-fast} in \(E=\frac{1}{2}mv^2\) or \(a\leq b\). Not (TODO: equation \textbackslash{}input\{secret\}) or (TODO: equation y=1).

\begin{quote}
Said\\
someone
\end{quote}

\begin{verbatim}
if (a) {
  b();
}
\end{verbatim}

bad top|`);
  });

  it('puts an equation in its own lines', () => {
    const math = String.raw`<span class="katex-display"><math><annotation encoding="application/x-tex">x\in\mathbb{R}</annotation></math></span>`;
    const { text } = paste(DOCUMENT, `<p>So <b>a ${math} b</b></p>`);
    expect(text).toContain('So \\textbf{a}\n\\[\n  x\\in\\mathbb{R}\n\\]\n\\textbf{b}|');
    expect(text).toContain('\\usepackage{amssymb}');
  });
});

describe('text without formatting', () => {
  it.each([
    ['VS Code', VS_CODE],
    ['a listing on a website', '<pre><code><b>\\alpha</b>{x}</code></pre>'],
    ['one word of code', '<code>\\alpha</code>'],
    ['a plain paragraph', '<p style="color:red;font-size:20px">Only <span>text</span></p>'],
    ['two paragraphs of a website', '<p>One</p><p>Two</p>'],
    [
      'a cell of Excel',
      '<meta name=ProgId content=Excel.Sheet><table><tr><td><b>x</b></td></tr></table>',
    ],
    ['a picture alone', '<img src="https://example.org/a.png">'],
    ['nothing', ''],
  ])('is pasted as before: %s', (_, html) => {
    expect(read(html).hasFormatting).toBe(false);
  });

  it('is changed for paragraphs of a word processor, which has only one line break there', () => {
    expect(body('<p class=MsoNormal>One</p><p class=MsoNormal>Two</p>')).toBe('One\n\nTwo|');
  });
});

describe('special characters', () => {
  it('cannot become commands', () => {
    expect(body('<p><b>a</b> \\input{x} & % $ # _ { } ~ ^ \\ -- "q" 5" [</p>')).toBe(
      String.raw`\textbf{a} \textbackslash{}input\{x\} \& \% \$ \# \_ \{ \} \textasciitilde{} \textasciicircum{} \textbackslash{} -\/- ${'``'}q'' 5'' [|`,
    );
  });

  it('are written as commands if the font does not have them', () => {
    const { text } = paste(
      DOCUMENT.replace('\\begin', '\\usepackage[T1]{fontenc}\n\\begin'),
      '<p><b>α</b> ≤ ℝ × 5\u00a0m</p>',
    );
    expect(text).toContain('\\textbf{$\\alpha$} $\\leq$ $\\mathbb{R}$ $\\times$ 5~m|');
    expect(text).toContain('{article}\n\\usepackage{amssymb}\n');
  });

  it('do no harm after a line break or at the start of an item', () => {
    expect(body('<p>a<br>[b]<br><br>*c</p><ul><li>[d]</li></ul>')).toBe(
      'a\\\\\n{[}b]\n\n*c\n\n\\begin{itemize}\n  \\item {[}d]\n\\end{itemize}\n\n|',
    );
  });
});

describe('links', () => {
  it.each([
    ['https://example.org/a b', 'https://example.org/a%20b'],
    [' HTTP://example.org', 'HTTP://example.org'],
    ['mailto:a@example.org', 'mailto:a@example.org'],
    ['https://example.org/{x}\\y', 'https://example.org/%7Bx%7D%5Cy'],
    ['https://example.org/é', 'https://example.org/%C3%A9'],
    ['java\nscript:alert(1)', null],
    ['file:///C:/a.txt', null],
    ['data:text/html,x', null],
    ['/page', null],
    ['#top', null],
  ])('reads the address %s', (href, address) => {
    expect(linkAddress(href)).toBe(address);
  });

  it('keep their address if the package cannot be added', () => {
    const html =
      '<p>See <a href="https://example.org/a_b">this</a> or <a href="mailto:a@b.org">a@b.org</a></p>';
    expect(inFile('A\n\n|', html)).toBe('A\n\nSee this (https://example.org/a\\_b) or a@b.org|');
    expect(paste('A\n\n|', html, ['\\documentclass{article}\\usepackage{hyperref}']).text).toBe(
      'A\n\nSee \\href{https://example.org/a_b}{this} or \\href{mailto:a@b.org}{a@b.org}|',
    );
  });

  it('load hyperref below the other packages, but above those that need it', () => {
    const settings =
      '\\documentclass{article}\n\\usepackage{float} % x\n\\iftrue\n\\usepackage{tikz}\n\\fi\n\\usepackage{cleveref}\n';
    const { text } = paste(
      `${settings}\\begin{document}\n|\n\\end{document}`,
      '<a href="https://example.org/">https://example.org/</a>',
    );
    expect(text).toContain(
      '{float} % x\n\\usepackage{hyperref}\n\\hypersetup{hidelinks}\n\\iftrue',
    );
    expect(text).toContain('\\begin{document}\n\\url{https://example.org/}|');
  });
});

describe('headings', () => {
  const HEADINGS = '<h1>A</h1><h2>B</h2><h4>C</h4><h1>D</h1>';
  const commands = (text: string | null) => text!.match(/\\[a-z]+(?=\{[A-D]\})/g);

  it('start with the highest one of the document, and leave no level out', () => {
    expect(commands(paste(DOCUMENT, HEADINGS).text)).toEqual([
      '\\section',
      '\\subsection',
      '\\subsubsection',
      '\\section',
    ]);
    expect(commands(paste(DOCUMENT.replace('article', 'report'), HEADINGS).text)).toEqual([
      '\\chapter',
      '\\section',
      '\\subsection',
      '\\chapter',
    ]);
    expect(commands(inFile('|', HEADINGS))).toHaveLength(4);
  });

  it('follow the heading above the cursor', () => {
    const html = '<h3>A</h3><h3>B</h3>';
    const under = (heading: string) =>
      commands(paste(DOCUMENT.replace('Hello.', heading), html).text);
    expect(under('Hello.')).toEqual(['\\section', '\\section']);
    expect(under('\\section{x}')).toEqual(['\\subsection', '\\subsection']);
    expect(under('\\subsection{x}')).toEqual(['\\subsubsection', '\\subsubsection']);
  });

  it('are bold text in a class without headings and in a list', () => {
    expect(paste(DOCUMENT.replace('article', 'letter'), '<h1>A</h1>').text).toContain(
      '\n\\textbf{A}|\n'.replace('|', ''),
    );
    expect(inFile('\\begin{itemize}\n  \\item x|\n\\end{itemize}', '<h1>A</h1><p>b</p>')).toContain(
      '\\item x\n\n\\textbf{A}\n\nb|\n\\end{itemize}',
    );
  });

  it('keep a note out of the table of contents', () => {
    const html = `<h1>A<a href="#_ftn1">1</a></h1><div id=ftn1 style='mso-element:footnote'><p>N</p></div>`;
    expect(inFile('|', html)).toContain('\\section[{A}]{A\\footnote{N}}');
  });
});

describe('lists', () => {
  it('are not deeper than LaTeX allows', () => {
    const nested = (depth: number): string =>
      depth === 0 ? '' : `<ol><li>x${nested(depth - 1)}</li><li>y</li></ol>`;
    const code = body(nested(7));
    expect(code.match(/\\begin/g)).toHaveLength(4);
    expect(code.match(/\\item [xy]/g)).toHaveLength(14);
  });

  it('become items of the list with the cursor', () => {
    const list = (item: string) => `\\begin{itemize}\n  \\item a\n  \\item${item}\n\\end{itemize}`;
    const html = '<ul><li>b</li><li>c<ul><li>d</li></ul></li></ul>';
    const items = 'b\n  \\item c\n    \\begin{itemize}\n      \\item d\n    \\end{itemize}|';
    expect(inFile(list(' |'), html)).toBe(list(` ${items}`));
    expect(inFile(list(' x|'), html)).toBe(list(` x\n  \\item ${items}`));
  });
});

describe('tables', () => {
  const cells = (rows: string[][]) =>
    `<table>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</table>`;

  it('stay between their paragraphs', () => {
    expect(
      body(
        `<p>A</p>${cells([
          ['a', '<b>b</b>'],
          ['1', '*'],
        ])}<p>B</p>`,
      ),
    ).toBe(
      String.raw`A

\begin{center}
  \begin{tabular}{rl}
    \toprule
    a & \textbf{b} \\
    \midrule
    1 & * \\
    \bottomrule
  \end{tabular}
\end{center}

B|`,
    );
  });

  it('use lines of LaTeX itself if booktabs cannot be added', () => {
    const code = inFile('|', cells([['a', 'b']]));
    expect(code).toContain('\\hline');
    expect(code).not.toContain('rule');
  });

  it('break long texts, and go on over several pages', () => {
    const long = 'Words '.repeat(30);
    const code = body(cells([['Nr', 'Text'], ...Array.from({ length: 40 }, () => ['1', long])]));
    expect(code).toMatch(/^\\begin\{longtable\}\{rp\{0\.\d\d\\linewidth\}\}/);
    expect(code).toContain('\\endfirsthead');
    const { text } = paste(
      DOCUMENT.replace('{article}', '[twocolumn]{article}'),
      cells(Array.from({ length: 40 }, () => ['a', 'b'])),
    );
    expect(text).not.toContain('longtable');
  });

  it('fill the place of joined cells, and ignore tables that only arrange a page', () => {
    const html = `<table><tr><td rowspan=2>a</td><td colspan=2>b</td></tr><tr><td>c</td><td>d</td></tr></table>`;
    expect(body(html)).toMatch(/a & b & {2}\\\\\n[^]*& c & d \\\\/);
    expect(body(`<table><tr><td><h1>A</h1><p>b</p></td></tr></table>`)).toBe('\\section{A}\n\nb|');
  });

  it('give their cells if there is nothing else', () => {
    const word = (inner: string) => read(inner.replace('<td>', '<td class=MsoNormal>'));
    expect(plainCells(word(cells([['<p>a</p><p>b</p>', 'c']])))).toEqual([['a b', 'c']]);
    expect(plainCells(word(`${cells([['a', 'c']])}<p>x</p>`))).toBeNull();
    expect(plainCells(word(cells([['a', '<a href="https://x.org">c</a>']])))).toBeNull();
  });
});

describe('the place of the cursor', () => {
  const HTML = '<h1>A</h1><p><b>b</b> c</p><ul><li>d</li></ul>';
  const FITS = 'Headings, lists and tables became normal text, because they do not fit here.';

  it.each([
    ['a heading', '\\section{x|y}', '\\section{xA \\textbf{b} c d|y}'],
    ['a bold word', '\\textbf{x|y} z', '\\textbf{xA b c d|y} z'],
    [
      'a caption',
      '\\begin{figure}\n\\includegraphics{a}\n\\caption{x|}\n\\end{figure}',
      '\\begin{figure}\n\\includegraphics{a}\n\\caption{xA \\textbf{b} c d|}\n\\end{figure}',
    ],
  ])('gets only a part of a sentence in %s', (_, before, after) => {
    expect(paste(before, HTML)).toEqual({ text: after, message: FITS });
  });

  it('is moved out of a bold word at its edge', () => {
    expect(inFile('\\textbf{x|}', '<h1>A</h1><p>b</p>')).toBe('\\textbf{x}\n\n\\section{A}\n\nb|');
  });

  it.each([
    ['a formula', '\\(x|y\\)'],
    ['a listing', '\\begin{verbatim}\nx|y\n\\end{verbatim}'],
    ['a table', '\\begin{tabular}{l}\nx|y\n\\end{tabular}'],
    ['a comment', '% x|y'],
    ['a reference', '\\ref{x|y}'],
    ['the settings', '\\documentclass{article}\n|\\title{x}\n\\begin{document}\n\\end{document}'],
    ['a file with only settings', '|\\documentclass{article}'],
  ])('wants the text itself in %s', (_, text) => {
    expect(inFile(text, HTML)).toBeNull();
  });

  it('joins the first and the last paragraph with the text around them', () => {
    const html = '<p class=MsoNormal>1</p><p class=MsoNormal>2</p>';
    expect(inFile('a |b', html)).toBe('a 1\n\n2|b');
    expect(inFile('a|b', '<h1>A</h1>')).toBe('a\n\n\\section{A}\n\n|b');
  });

  it('replaces the selected text without breaking the code around it', () => {
    expect(inFile('\\textbf{a |b} c| d', '<p><i>x</i></p>')).toBe('\\textbf{a \\textit{x}|} d');
    expect(inFile('One |two| three', '<p><i>x</i></p>')).toBe('One \\textit{x}| three');
  });

  it('keeps a space at the edge of the copied text', () => {
    expect(paste('a|b', '<i>x</i> ', [], ' x ').text).toBe('a \\textit{x} |b');
  });
});

describe('readPasteSettings', () => {
  it('reads all files', () => {
    const settings = readPasteSettings([
      '\\chapter{x}',
      '\\documentclass[a4paper,twocolumn]{article}\n\\usepackage{mathtools, float}\n% \\usepackage{no}',
    ]);
    expect(settings.topLevel).toBe(0);
    expect(settings.isTwoColumn).toBe(true);
    expect([...settings.packages]).toEqual(['mathtools', 'float', 'amsmath']);
  });
});
