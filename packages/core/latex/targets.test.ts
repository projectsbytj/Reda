import { describe, expect, it } from 'vitest';
import type { DocumentInfo } from '../project/documentInfo.ts';
import { readAux } from './auxFile.ts';
import { findTargets, keepNumbers, knowDocument, numberDocument, type Target } from './targets.ts';
import { countWords, visibleText } from './visibleText.ts';

const wrap = (body: string, documentClass = 'article') =>
  `\\documentclass{${documentClass}}\n\\begin{document}\n${body}\n\\end{document}`;

const info = (
  sources: Record<string, string>,
  labels: Record<string, string> = {},
): DocumentInfo => ({
  rootFile: 'main.tex',
  sources: Object.entries(sources).map(([file, text]) => ({ file, text })),
  labels,
  citations: {},
  bibliography: [],
});

/** Kind, number, title and labels of each target. */
function numbered(sources: Record<string, string>, labels?: Record<string, string>) {
  const known = knowDocument(info(sources, labels));
  return numberDocument(known, 'main.tex', sources['main.tex']!).map(
    ({ kind, number, title, labels: names }) => [kind, number, title, ...names],
  );
}

const FIGURE =
  '\\begin{figure}\n\\includegraphics{a}\n\\caption{Beam}\\label{fig:a}\n\\end{figure}';

describe('findTargets', () => {
  it('finds headings, figures, tables, equations and items with their labels', () => {
    expect(
      numbered({
        'main.tex': wrap(
          [
            '\\section{One}\\label{sec:a}\\label{sec:b}',
            '\\subsection{Part}',
            '\\section*{No number}',
            FIGURE,
            '\\begin{equation}\\label{eq:a} a=b \\end{equation}',
            '\\begin{align} c&=d \\\\ e&=f \\nonumber \\\\ g&=\\begin{matrix}1\\\\2\\end{matrix}\\label{eq:g}\\end{align}',
            '\\[ x \\]',
            '\\begin{enumerate}\\item First \\item\\label{it:2} Second \\end{enumerate}',
            '\\section{Two}',
          ].join('\n'),
        ),
      }),
    ).toEqual([
      ['heading', '1', 'One', 'sec:a', 'sec:b'],
      ['heading', '1.1', 'Part'],
      ['heading', null, 'No number'],
      ['figure', '1', 'Beam', 'fig:a'],
      ['equation', '1', 'a=b', 'eq:a'],
      ['equation', '2', 'c=d'],
      ['equation', null, 'e=f'],
      ['equation', '3', 'g=\\begin{matrix}1\\\\2\\end{matrix}', 'eq:g'],
      ['item', null, 'Second', 'it:2'],
      ['heading', '2', 'Two'],
    ]);
  });

  it('reads a figure, and each of its parts with a caption', () => {
    const text = wrap(
      '\\begin{figure}\\begin{subfigure}{4cm}\\caption{Left}\\label{fig:l}\\end{subfigure}\\caption{Both}\\label{fig:b}\\end{figure}',
    );
    expect(findTargets(text)).toMatchObject([
      { kind: 'figure', title: 'Both', labels: ['fig:b'] },
      { kind: 'part', title: 'Left', labels: ['fig:l'], part: { letter: 'a' } },
    ]);
  });

  it('numbers parts as the package subcaption does', () => {
    const part = (caption: string) =>
      `\\begin{subfigure}{4cm}\\includegraphics{a}${caption}\\end{subfigure}`;
    const text = wrap(
      [
        FIGURE,
        '\\begin{figure}',
        part(''),
        part('\\caption*{Star}'),
        part('\\caption{}\\label{fig:x}'),
        `% ${part('\\caption{Old}')}`,
        part('\\caption[Short]{Bent \\textbf{beam}}'),
        '\\caption{Both}\\label{fig:b}',
        '\\end{figure}',
        `\\begin{figure}${part('\\caption{No number}')}\\end{figure}`,
        FIGURE.replace('fig:a', 'fig:c'),
      ].join('\n'),
    );
    const parts = [
      ['part', '2a', '', 'fig:x'],
      ['part', '2b', 'Bent \\textbf{beam}'],
    ];
    expect(numbered({ 'main.tex': text }).filter(([kind]) => kind === 'part')).toEqual(parts);
    expect(numbered({ 'main.tex': text }).at(-1)).toEqual(['figure', '3', 'Beam', 'fig:c']);
    // Other letters in the PDF are only known from LaTeX itself.
    const other = numbered({ 'main.tex': text }, { 'fig:x': '2 (i)', 'fig:b': '2' });
    expect(other.map(([, number]) => number)).toEqual(['1', '2', '2 (i)', null, '3']);
  });

  it('says where a label can be added', () => {
    const text = wrap(`\\section{One}\n${FIGURE}\n\\begin{equation}\n  a\n\\end{equation}`);
    const added = findTargets(text)
      .toReversed()
      .reduce((result, target) => {
        const { labelAt } = target as Target;
        return `${result.slice(0, labelAt)}\\label{NEW}${result.slice(labelAt)}`;
      }, text);
    expect(added).toContain('\\section{One}\\label{NEW}');
    expect(added).toContain('\\caption{Beam}\\label{NEW}');
    expect(added).toContain('\\begin{equation}\\label{NEW}');
  });
});

describe('numbers', () => {
  it('go on in included files and start again with each chapter', () => {
    const sources = {
      'main.tex': wrap(`\\chapter{A}\n${FIGURE}\n\\input{parts/b}\n\\section{End}`, 'report'),
      'parts/b.tex': `\\chapter{B}\n\\section{S}\n${FIGURE.replace('fig:a', 'fig:b')}`,
    };
    expect(numbered(sources).map(([, number]) => number)).toEqual([
      '1',
      '1.1',
      '2',
      '2.1',
      '2.1',
      '2.2',
    ]);
    // Typing in a part of the document counts too.
    const live = numberDocument(knowDocument(info(sources)), 'parts/b.tex', '\\section{S}\n');
    expect(live.map(({ number }) => number)).toEqual(['1', '1.1', '1.1', '1.2']);
  });

  it('stay after a failed compile', () => {
    const text = wrap(FIGURE);
    const old = knowDocument(info({ 'main.tex': text }, { 'fig:a': '1' }));
    const next = wrap(`${FIGURE.replace('fig:a', 'fig:0')}\n${FIGURE}`);
    const known = keepNumbers(old, info({ 'main.tex': next }));
    expect(numberDocument(known, 'main.tex', next).map(({ number }) => number)).toEqual(['1', '2']);
  });

  it('stay the same with a list of symbols, which has no number', () => {
    const list = '\\addtocounter{table}{-1}\\begin{longtable}{l}\n  $a$ \\\\\n\\end{longtable}\n';
    // Another way to count would only leave the numbers of LaTeX, and there is none here.
    expect(numbered({ 'main.tex': wrap(list + FIGURE) })).toEqual(
      numbered({ 'main.tex': wrap(FIGURE) }),
    );
  });

  it('come from LaTeX when it counts in another way', () => {
    const text = wrap(
      `\\section{One}\\label{sec:a}\n${FIGURE}\n${FIGURE.replace('fig:a', 'fig:b')}`,
    );
    const labels = { 'sec:a': '1', 'fig:a': 'I', 'fig:b': 'II' };
    expect(numbered({ 'main.tex': text }, labels).map(([, number]) => number)).toEqual([
      '1',
      'I',
      'II',
    ]);
    const custom = text.replace('\\begin{document}', '\\numberwithin{figure}{section}$&');
    expect(numbered({ 'main.tex': custom }, { 'fig:a': '1.1' }).map(([, n]) => n)).toEqual([
      null,
      '1.1',
      null,
    ]);
    const other = text.replace('{article}', '{journal}');
    expect(numbered({ 'main.tex': other }).map(([, n]) => n)).toEqual([null, null, null]);
  });
});

describe('readAux', () => {
  it('reads numbers with and without extra packages', () => {
    const facts = readAux(
      [
        '\\relax',
        '\\bibcite{k}{1}',
        '\\bibcite{n}{{2}{1953}{{Watson and Crick}}{{}}}',
        '\\bibcite{m}{{3}{}{{}}{{}}}',
        '\\newlabel{fig:x}{{1.2}{4}{Cap \\textbf {x}}{figure.1}{}}',
        '\\newlabel{fig:x@cref}{{[figure][1][]1}{[1][1][]1}}',
        '\\newlabel{it}{{\\textit {a}}{1}}',
        '\\@input{part.aux}',
      ].join('\n'),
    );
    expect(facts).toEqual({
      labels: { 'fig:x': '1.2', it: 'a' },
      citations: { k: '1', n: 'Watson and Crick, 1953', m: '3' },
      inputs: ['part.aux'],
    });
  });
});

describe('words', () => {
  it.each([
    ['Two words.', 2],
    ["It doesn't count 3.5 twice, state-of-the-art", 6],
    ['b\\textbf{o}ld % not this', 1],
    ['\\section{Title}Text $a + b$ and \\cite{key}~\\ref{x}', 3],
    ['\\begin{itemize}\\item One\\item Two\\end{itemize}', 2],
    ["Größe caf\\'e", 2],
    [`Before ${''}\n${FIGURE}\nafter`, 3],
    ['\\begin{tabular}{l}\n not counted \\\\\n\\end{tabular}', 0],
  ])('counts "%s"', (text, words) => {
    expect(countWords(text)).toBe(words);
    expect(countWords(wrap(text))).toBe(words);
  });

  it('counts a part of the text', () => {
    const text = 'One \\textbf{two three} four';
    expect(countWords(text, { from: 4, to: 15 })).toBe(1);
    expect(visibleText(text)).toBe('One two three four');
  });
});
