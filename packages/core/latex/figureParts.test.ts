/**
 * Tests images side by side: which figures become pictures, their rows, and what the controls
 * of the parts change.
 */

import { describe, expect, it } from 'vitest';
import {
  addImages,
  conflictingPackage,
  movePart,
  removePart,
  setPartCaption,
  setPartImage,
  setPartWidth,
} from './figureParts.ts';
import { partRows } from './figureRows.ts';
import { scanLatex, type FigureNode } from './scanLatex.ts';
import type { TextEdit } from './visualEdits.ts';
import { countWords, maskCode } from './visibleText.ts';

const SINGLE = [
  '\\begin{figure}[htbp]',
  '  \\centering',
  '  \\includegraphics[width=0.8\\linewidth]{figures/a.png}',
  '  \\caption{Beam}',
  '  \\label{fig:beam}',
  '\\end{figure}',
].join('\n');

const part = (name: string, { width = '0.48\\linewidth', caption = '', place = '[t]' } = {}) =>
  [
    `  \\begin{subfigure}${place}{${width}}`,
    '    \\centering',
    `    \\includegraphics[width=\\linewidth]{figures/${name}.png}`,
    `    \\caption{${caption}}`,
    '  \\end{subfigure}',
  ].join('\n');

const figure = (...inner: string[]) =>
  [
    '\\begin{figure}[htbp]',
    '  \\centering',
    inner.join(''),
    '  \\caption{Beam}',
    '  \\label{fig:beam}',
    '\\end{figure}',
  ].join('\n');

const BESIDE = '\\hfill\n';
const BELOW = '\\par\\medskip\n';

/** The only figure of a text. */
function read(text: string): FigureNode {
  const node = scanLatex(text).find(({ kind }) => kind === 'figure');
  if (node?.kind !== 'figure') throw new Error(`This is not drawn:\n${text}`);
  return node;
}

function applied(text: string, edit: TextEdit | null): string {
  if (!edit) throw new Error('Nothing was changed');
  let result = text;
  let last = Infinity;
  for (const { from, to, insert } of edit.changes.toReversed()) {
    expect(to).toBeLessThanOrEqual(last);
    last = from;
    result = result.slice(0, from) + insert + result.slice(to);
  }
  // Every change gives a figure that is still drawn.
  read(result);
  return result;
}

const add = (
  text: string,
  index: number,
  side: 'left' | 'right',
  names: string[],
  isTall = false,
) =>
  applied(
    text,
    addImages(
      text,
      scanLatex(text),
      read(text),
      index,
      side,
      names.map((name) => ({ path: `figures/${name}.png`, isTall })),
    ),
  );

/** The rows as in "ab|c". */
const rows = (text: string) =>
  partRows(text, read(text))
    .map((row) => row.parts.map((index) => String.fromCharCode(97 + index)).join(''))
    .join('|');
const images = (text: string) => [...text.matchAll(/figures\/(\w+)/g)].map(([, name]) => name);
const widths = (text: string) => read(text).parts.map(({ share }) => share);

describe('adding an image beside another one', () => {
  it('makes parts of a normal figure, which keeps its caption and label', () => {
    expect(add(SINGLE, 0, 'right', ['b'])).toBe(figure(part('a'), BESIDE, part('b')));
    expect(add(SINGLE, 0, 'left', ['b'])).toBe(figure(part('b'), BESIDE, part('a')));
  });

  it('puts two or three images in a row', () => {
    let text = add(SINGLE, 0, 'right', ['b']);
    const third = { width: '0.31\\linewidth' };
    text = add(text, 0, 'right', ['c']);
    expect(text).toBe(figure(part('a', third), BESIDE, part('c', third), BESIDE, part('b', third)));
    text = add(text, 2, 'right', ['d']);
    expect(text).toBe(figure(part('a'), BESIDE, part('c'), BELOW, part('b'), BESIDE, part('d')));
    expect(rows(text)).toBe('ab|cd');
    text = add(text, 3, 'right', ['e']);
    expect([rows(text), images(text).join('')]).toEqual(['abc|de', 'acbde']);
    expect(rows(add(text, 0, 'left', ['f']))).toBe('abc|def');
    expect(add(SINGLE, 0, 'right', ['b', 'c'])).toContain('0.31');
  });

  it('loads the package in the same step, but not twice', () => {
    const wrap = (settings: string) =>
      `\\documentclass{article}\n${settings}\\begin{document}\n${SINGLE}\n\\end{document}\n`;
    const text = add(wrap(''), 0, 'right', ['b']);
    expect(text).toMatch(/^\\documentclass\{article\}\n\\usepackage\{subcaption\}\n/);
    expect(add(text, 0, 'right', ['c']).split('subcaption')).toHaveLength(2);
    expect(conflictingPackage(new Set(['graphicx', 'subfig']))).toBe('subfig');
    expect(conflictingPackage(new Set(['subcaption']))).toBeNull();
  });

  it('keeps widths that the user has chosen, and uses the room beside them', () => {
    const text = figure(part('a', { width: '0.4\\textwidth', place: '[b]' }));
    const result = add(text, 0, 'right', ['b']);
    expect(widths(result)).toEqual([0.4, 0.48]);
    expect(result).toContain('\\begin{subfigure}[b]{0.48\\textwidth}');
    const full = figure(
      part('a', { width: '0.6\\linewidth' }),
      BESIDE,
      part('b', { width: '0.35\\linewidth' }),
    );
    const third = add(full, 1, 'right', ['c']);
    expect([widths(third), rows(third)]).toEqual([[0.6, 0.35, 0.35], 'ab|c']);
  });

  it('keeps all rows of tall images on the page', () => {
    const tall = SINGLE.replace(
      '0.8\\linewidth',
      '0.8\\linewidth, height=0.8\\textheight, keepaspectratio',
    );
    const two = add(tall, 0, 'right', ['b'], true);
    expect(two.match(/height=[\d.]+/g)).toEqual(['height=0.8', 'height=0.8']);
    const four = add(two, 1, 'right', ['c', 'd'], true);
    expect(four.match(/height=[\d.]+/g)).toEqual(Array(4).fill('height=0.36'));
    const three = applied(four, removePart(four, read(four), 3));
    expect(three.match(/height=[\d.]+/g)).toEqual(Array(3).fill('height=0.8'));
  });

  it('replaces another size of the image', () => {
    const text = SINGLE.replace('width=0.8\\linewidth', 'height=5cm, alt=A beam');
    expect(add(text, 0, 'right', ['b'])).toContain('[width=\\linewidth, alt=A beam]{figures/a');
    expect(add(SINGLE.replace(/\[width.*?\]/, ''), 0, 'right', ['b'])).toBe(
      figure(part('a'), BESIDE, part('b')),
    );
  });
});

describe('changing parts', () => {
  const two = figure(part('a', { caption: 'One' }), BESIDE, part('b', { caption: 'Two' }));

  it('sets a width, and moves a part that does not fit below', () => {
    const edit = setPartWidth(two, read(two), 1, 30)!;
    expect(edit.changes).toHaveLength(1);
    expect(edit.changes[0]!.to - edit.changes[0]!.from).toBeLessThan(5);
    const wide = applied(two, setPartWidth(two, read(two), 0, 60));
    expect(wide).toBe(
      figure(
        part('a', { caption: 'One', width: '0.6\\linewidth' }),
        BELOW,
        part('b', { caption: 'Two' }),
      ),
    );
    expect(applied(wide, setPartWidth(wide, read(wide), 0, 48))).toBe(two);
    expect(setPartWidth(two, read(two), 0, 48)).toBeNull();
    expect(applied(two, setPartWidth(two, read(two), 0, 100))).toContain('{\\linewidth}');
  });

  it('keeps line breaks of the user', () => {
    const text = figure(part('a', { width: '0.2\\linewidth' }), '\n\n', part('b'));
    const result = applied(text, setPartWidth(text, read(text), 1, 30));
    expect([rows(result), result]).toEqual(['a|b', text.replace('0.48', '0.3')]);
    const quad = figure(part('a'), ' \\quad\n', part('b'));
    expect(applied(quad, setPartWidth(quad, read(quad), 0, 40))).toBe(quad.replace('0.48', '0.4'));
    expect(rows(applied(quad, setPartWidth(quad, read(quad), 0, 60)))).toBe('a|b');
  });

  it('moves a part with its caption', () => {
    const result = applied(two, movePart(two, read(two), 0, 'right'));
    expect(result).toBe(
      figure(part('b', { caption: 'Two' }), BESIDE, part('a', { caption: 'One' })),
    );
    expect(applied(result, movePart(result, read(result), 1, 'left'))).toBe(two);
    expect(movePart(two, read(two), 0, 'left')).toBeNull();
    expect(movePart(two, read(two), 1, 'right')).toBeNull();
  });

  it('removes a part', () => {
    const three = add(two, 1, 'right', ['c']);
    expect(applied(three, removePart(three, read(three), 2))).toBe(two);
    const first = applied(three, removePart(three, read(three), 0));
    expect([images(first), widths(first)]).toEqual([
      ['b', 'c'],
      [0.48, 0.48],
    ]);
  });

  it('makes a normal figure of the last part, and keeps its words and labels', () => {
    const plain = add(SINGLE, 0, 'right', ['b']);
    expect(applied(plain, removePart(plain, read(plain), 1))).toBe(SINGLE);
    const labelled = two.replace('{Two}', '{Two}\\label{fig:two}');
    expect(applied(labelled, removePart(labelled, read(labelled), 0))).toBe(
      SINGLE.replace('/a.png', '/b.png').replace('{Beam}', '{Beam. Two}\\label{fig:two}'),
    );
    const noCaption = labelled.replace('  \\caption{Beam}\n  \\label{fig:beam}\n', '');
    expect(applied(noCaption, removePart(noCaption, read(noCaption), 0))).toContain(
      '{figures/b.png}\n  \\caption{Two}\\label{fig:two}\n\\end{figure}',
    );
  });

  it('writes a caption and shows another image', () => {
    const result = applied(two, setPartCaption(two, read(two), 1, 'Bent \\emph{beam}'));
    expect(result).toBe(two.replace('Two', 'Bent \\emph{beam}'));
    expect(setPartCaption(two, read(two), 1, 'Two')).toBeNull();
    const image = { path: 'figures/c.png', isTall: true };
    expect(applied(two, setPartImage(two, read(two), 1, image))).toBe(
      two.replace(']{figures/b.png', ', height=0.8\\textheight, keepaspectratio]{figures/c.png'),
    );
  });
});

describe('which figures are drawn', () => {
  const kinds = (text: string) => scanLatex(text).map(({ kind }) => kind);

  it.each([
    ['no space', '%\n', 'ab'],
    ['a space', '\n', 'ab'],
    ['\\quad', '\\quad\n', 'ab'],
    ['a tie between comments', '%\n  ~%\n', 'ab'],
    ['a length', '\\hspace{0.02\\textwidth}', 'ab'],
    ['an empty line', '\n\n', 'a|b'],
    ['an empty line after a comment', '%\n\n', 'a|b'],
    ['a line break', ' \\\\\n', 'a|b'],
    ['a line break with space', '\\\\[1ex]\n', 'a|b'],
    ['space between the rows', '\n\n\\bigskip\n\n', 'a|b'],
  ])('with %s between the parts', (_, gap, expected) => {
    expect(rows(figure(part('a'), gap, part('b')))).toBe(expected);
  });

  it('knows when LaTeX starts a new row', () => {
    const half = part('a', { width: '0.5\\linewidth' });
    // Together with a space, two halves are too wide.
    expect(rows(figure(half, '\n', half))).toBe('a|b');
    expect(rows(figure(half, '%\n', half))).toBe('ab');
    const third = part('a', { width: '0.3\\linewidth' });
    expect(rows(figure(third, BESIDE, third, BESIDE, third, BESIDE, third))).toBe('abc|d');
  });

  it('reads the letters, the places and the widths', () => {
    const text = figure(
      part('a', { place: '' }).replace('    \\caption{}\n', ''),
      BESIDE,
      part('b', { place: '[b]', width: '.3\\textwidth' }),
    );
    expect(read(text).parts).toMatchObject([
      { letter: null, position: 'c', share: 0.48, caption: null },
      { letter: 'a', position: 'b', share: 0.3 },
    ]);
    expect(read(SINGLE).parts).toEqual([]);
  });

  it.each([
    ['a width that is a length', part('a', { width: '5cm' })],
    ['other code in a part', part('a').replace('\\centering', '\\centering Text')],
    ['a cropped image', part('a').replace('[width', '[trim=1 2 3 4, clip, width')],
    ['a comment', `${part('a')} % the left one\n`],
    ['a comment in a part', part('a').replace('\\centering', '\\centering % x')],
    ['a part without an image', part('a').replace(/ *\\includegraphics.*\n/, '')],
    ['another environment', part('a').replaceAll('subfigure', 'minipage')],
    ['another command', '\\subfloat[A]{\\includegraphics{a}}'],
    ['a box for the caption', '\\subcaptionbox{A}{\\includegraphics{a}}'],
    ['an image beside the parts', `${part('a')}\\includegraphics{b}`],
    ['a caption between the parts', `${part('a')}\\caption{x}${part('b')}`],
    ['a height for the part', part('a', { place: '[t][5cm]' })],
    ['space at the start of a row', `${part('a')}\\\\ \\hfill ${part('b')}`],
  ])('leaves %s as code', (_, inner) => {
    expect(kinds(`\\begin{figure}\n${inner}\n\\end{figure}`)).toEqual(['chip']);
  });

  it('leaves rows as code that LaTeX would stretch', () => {
    const text = figure(part('a'), '\n', part('b'), '\n', part('c'));
    expect(rows(text)).toBe('ab|c');
    expect(kinds(text.replace('  \\centering\n  ', '  '))).toEqual(['chip']);
  });

  it('leaves parts as code that are too wide for one of two columns', () => {
    const wrap = (text: string) =>
      `\\documentclass[twocolumn]{article}\n\\begin{document}\n${text}\n\\end{document}`;
    const wide = figure(part('a', { width: '0.48\\textwidth' }), BESIDE, part('b'));
    expect(kinds(wrap(wide))).toContain('chip');
    expect(kinds(wrap(wide.replaceAll('{figure}', '{figure*}')))).toContain('figure');
    expect(kinds(wrap(figure(part('a'), BESIDE, part('b'))))).toContain('figure');
  });

  it('counts the words of all captions, without their code', () => {
    const text = figure(part('a', { caption: 'Bent \\textbf{steel} $x$' }), BESIDE, part('b'));
    expect(countWords(text)).toBe(3);
    expect(maskCode(text)).toHaveLength(text.length);
    expect(maskCode(text).replace(/\0+/g, '|')).toBe('|Bent |steel| |Beam|');
  });
});
