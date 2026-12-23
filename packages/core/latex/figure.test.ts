/**
 * Tests where a pasted image goes, and what the controls of a figure change. "|" marks the
 * cursor.
 */

import { describe, expect, it } from 'vitest';
import {
  addCaption,
  figureHeightLimit,
  figurePlacement,
  figureSize,
  insertFigure,
  removeFigure,
  setFigureImage,
  setFigurePlacement,
  setFigureWidth,
} from './figure.ts';
import { scanLatex, type FigureNode, type LatexNode } from './scanLatex.ts';
import type { TextEdit } from './visualEdits.ts';

const FIGURE = [
  '\\begin{figure}[htbp]',
  '  \\centering',
  '  \\includegraphics[width=0.8\\linewidth]{figures/beam.png}',
  '  \\caption{|}',
  '  \\label{fig:beam}',
  '\\end{figure}',
].join('\n');

/** Inserts a figure and shortens it to FIG, so the text around it is easy to read. */
function insert(marked: string): string | null {
  const cursor = marked.indexOf('|');
  const text = marked.replace('|', '');
  const range = { from: cursor, to: cursor };
  const edit = insertFigure(text, scanLatex(text), range, 'figures/beam.png');
  if (!edit) return null;
  let result = text;
  for (const { from, to, insert } of edit.changes.toReversed()) {
    result = result.slice(0, from) + insert + result.slice(to);
  }
  result = `${result.slice(0, edit.cursor)}|${result.slice(edit.cursor)}`;
  expect(result).toContain(FIGURE);
  return result.replace(FIGURE, 'FIG');
}

describe('the place of the figure', () => {
  it.each([
    ['an empty file', '|', 'FIG\n'],
    ['the end of a line', 'One.|\n\nTwo.', 'One.\n\nFIG\n\nTwo.'],
    ['the middle of a sentence', 'On|e.\n\nTwo.', 'One.\n\nFIG\n\nTwo.'],
    [
      'a paragraph of several lines',
      'On|e\ntwo\nthree.\n\nFour.',
      'One\ntwo\nthree.\n\nFIG\n\nFour.',
    ],
    ['an empty line between paragraphs', 'One.\n|\nTwo.', 'One.\n\nFIG\n\nTwo.'],
    ['one of several empty lines', 'One.\n\n|\n\nTwo.', 'One.\n\nFIG\n\nTwo.'],
    ['a line before a heading', 'On|e.\n\\section{A}', 'One.\n\nFIG\n\n\\section{A}'],
    ['a heading', '\\section{A|b}\n\nText.', '\\section{Ab}\n\nFIG\n\nText.'],
    ['bold text', 'a \\textbf{b|c} d', 'a \\textbf{bc} d\n\nFIG\n'],
    [
      'a list in a list',
      '\\begin{itemize}\n\\item \\begin{itemize}\n\\item a|b\n\\end{itemize}\n\\end{itemize}\nText.',
      '\\begin{itemize}\n\\item \\begin{itemize}\n\\item ab\n\\end{itemize}\n\\end{itemize}\nText.\n\nFIG\n',
    ],
    ['an equation', 'a\n\\[\n  x|\n\\]\n\nb', 'a\n\\[\n  x\n\\]\n\nFIG\n\nb'],
    [
      'another figure',
      '\\begin{figure}\n\\caption{a|}\n\\end{figure}\n\nText.',
      '\\begin{figure}\n\\caption{a}\n\\end{figure}\n\nFIG\n\nText.',
    ],
  ])('%s', (_name, before, after) => {
    expect(insert(before)).toBe(after);
  });

  const start = '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n';
  it.each([
    [
      'above \\end{document}',
      `${start}Te|xt.\n\\end{document}\n`,
      `${start}Text.\n\nFIG\n\\end{document}\n`,
    ],
    [
      'in the settings',
      `|${start}\nText.\n\\end{document}`,
      `${start}\nFIG\n\nText.\n\\end{document}`,
    ],
    [
      'after the end',
      `${start}Text.\n\\end{document}\nno|te`,
      `${start}Text.\n\nFIG\n\\end{document}\nnote`,
    ],
    ['in an empty document', `${start}|\\end{document}`, `${start}\nFIG\n\\end{document}`],
  ])('%s', (_name, before, after) => {
    expect(insert(before)).toBe(after);
  });

  it('nowhere without \\begin{document}', () => {
    expect(insert('\\documentclass{article}\n|')).toBeNull();
  });
});

describe('the package for images', () => {
  const document = (settings: string) => `${settings}\\begin{document}\nText.|\n\\end{document}`;
  const settingsAfter = (settings: string) =>
    insert(document(settings))?.split('\\begin{document}')[0];

  it.each([
    [
      'is added',
      '\\documentclass{article}\n',
      '\\documentclass{article}\n\\usepackage{graphicx}\n',
    ],
    [
      'goes after options and a comment',
      '% x\n\\documentclass[a4paper,\n 11pt]{article} % \\usepackage{graphicx}\n\\usepackage{tikz}\n',
      '% x\n\\documentclass[a4paper,\n 11pt]{article} % \\usepackage{graphicx}\n\\usepackage{graphicx}\n\\usepackage{tikz}\n',
    ],
    [
      'works on one line',
      '\\documentclass{article}',
      '\\documentclass{article}\n\\usepackage{graphicx}\n',
    ],
  ])('%s', (_name, before, after) => {
    expect(settingsAfter(before)).toBe(after);
  });

  it.each([
    '\\documentclass{article}\n\\usepackage{graphicx}\n',
    '\\documentclass{article}\n\\usepackage[draft]{amsmath, graphicx}\n',
  ])('is not added twice: %s', (settings) => {
    expect(settingsAfter(settings)).toBe(settings);
  });

  it('is not added to a part of a document', () => {
    expect(insert('Text.|')).toBe('Text.\n\nFIG\n');
  });
});

describe('the controls of a figure', () => {
  /** Finds the figure in a text and applies one control. */
  function change(
    text: string,
    control: (figure: FigureNode, nodes: LatexNode[]) => TextEdit | null,
  ): string {
    const nodes = scanLatex(text);
    const edit = control(
      nodes.find((node) => node.kind === 'figure')!,
      nodes,
    );
    if (!edit) return 'nothing';
    let result = text;
    for (const { from, to, insert } of edit.changes.toReversed()) {
      result = result.slice(0, from) + insert + result.slice(to);
    }
    if (edit.cursor === undefined) return result;
    return `${result.slice(0, edit.cursor)}|${result.slice(edit.cursor)}`;
  }
  /** A figure in the style of someone else, with these options for the image. */
  const figure = (options: string, placement = '') =>
    `\\begin{figure}${placement}\n\t\\includegraphics${options}{a.png}\n\\caption{x}\\label{y}\\end{figure}`;

  it.each([
    ['[width=0.8\\linewidth]', 60, '[width=0.6\\linewidth]'],
    ['[width=0.8\\linewidth]', 100, '[width=\\linewidth]'],
    ['[width=\\textwidth]', 40, '[width=0.4\\textwidth]'],
    ['[ alt=x, width = .5 \\columnwidth ]', 35, '[ alt=x, width = 0.35 \\columnwidth ]'],
    ['', 60, '[width=0.6\\linewidth]'],
    ['[]', 60, '[width=0.6\\linewidth]'],
    ['[width=8cm]', 60, '[width=0.6\\linewidth]'],
    ['[scale=0.5]', 100, '[width=\\linewidth]'],
    [
      '[height=3cm, width=0.5\\textwidth, keepaspectratio]',
      60,
      '[width=0.6\\textwidth, keepaspectratio]',
    ],
  ])('changes the width of %j to %i %%', (before, percent, after) => {
    const text = figure(before);
    expect(change(text, (node) => setFigureWidth(text, node, percent))).toBe(figure(after));
  });

  const LIMIT = 'height=0.8\\textheight';
  it.each([
    ['[width=0.8\\linewidth]', 60, `[width=0.6\\linewidth, ${LIMIT}, keepaspectratio]`],
    [
      '[width=0.8\\linewidth, alt=x]',
      80,
      `[width=0.8\\linewidth, ${LIMIT}, keepaspectratio, alt=x]`,
    ],
    ['', 100, `[width=\\linewidth, ${LIMIT}, keepaspectratio]`],
    ['[scale=2]', 60, `[width=0.6\\linewidth, ${LIMIT}, keepaspectratio]`],
    ['[height=30cm]', 60, `[width=0.6\\linewidth, ${LIMIT}, keepaspectratio]`],
    [
      '[keepaspectratio, width=\\textwidth]',
      60,
      `[keepaspectratio, width=0.6\\textwidth, ${LIMIT}]`,
    ],
    // A limit that is there already stays, whatever its number is.
    [
      '[width=0.8\\linewidth, height=.5\\textheight, keepaspectratio]',
      60,
      '[width=0.6\\linewidth, height=.5\\textheight, keepaspectratio]',
    ],
  ])('keeps a tall image with %j within the page at %i %%', (before, percent, after) => {
    const text = figure(before);
    const result = change(text, (node) => setFigureWidth(text, node, percent, true));
    expect(result).toBe(figure(after));
    // Choosing the same width again changes nothing, for any image.
    for (const isTall of [true, false]) {
      expect(change(result, (node) => setFigureWidth(result, node, percent, isTall))).toBe(
        'nothing',
      );
    }
  });

  it('limits the height of a tall image that is inserted or replaces another one', () => {
    const limited = `width=0.8\\linewidth, ${LIMIT}, keepaspectratio]{figures/a.png}`;
    const edit = insertFigure('', [], { from: 0, to: 0 }, 'figures/a.png', true);
    expect(edit?.changes[0]?.insert).toContain(limited);

    const replace = (options: string) => {
      const text = figure(options);
      return change(text, (node) => setFigureImage(node, 'b.png', true));
    };
    const withB = (options: string) => figure(options).replace('a.png', 'b.png');
    expect(replace('[width=8cm]')).toBe(withB(`[width=8cm, ${LIMIT}, keepaspectratio]`));
    for (const options of ['', '[height=3cm]', '[width=3cm, height=4cm, keepaspectratio]']) {
      expect(replace(options)).toBe(withB(options));
    }
  });

  it.each([
    ['[width=8cm]', null],
    ['[height=100pt]', null],
    ['[width=8cm, height=100pt, keepaspectratio]', 100],
    ['[width=8cm, height=0.5\\textheight, keepaspectratio]', 275],
    ['[width=8cm, height=\\myheight, keepaspectratio]', null],
  ])('finds the height limit of %j', (options, limit) => {
    expect(figureHeightLimit(scanLatex(figure(options))[0] as FigureNode)).toBe(limit);
  });

  it('changes nothing when the width is the same', () => {
    for (const [options, percent] of [
      ['[width=.57\\textwidth]', 57],
      ['[width=\\linewidth]', 100],
    ] as const) {
      const text = figure(options);
      expect(change(text, (node) => setFigureWidth(text, node, percent))).toBe('nothing');
    }
  });

  it.each([
    ['', { kind: 'original', scale: 1 }],
    ['[scale=.5]', { kind: 'original', scale: 0.5 }],
    ['[width=\\linewidth]', { kind: 'share', share: 1 }],
    ['[width=0.75\\textwidth]', { kind: 'share', share: 0.75 }],
    ['[width=8cm]', { kind: 'width', label: '8 cm' }],
    ['[height=2.5 in]', { kind: 'height', label: '2.5 in high' }],
    ['[height=0.5\\textheight]', { kind: 'height', label: '50 % of the page height' }],
    ['[width=\\figurewidth]', { kind: 'unknown', label: '\\figurewidth' }],
  ])('describes the size %j', (options, size) => {
    const [node] = scanLatex(figure(options));
    expect(figureSize(node as FigureNode)).toMatchObject(size);
  });

  it.each([
    ['[htbp]', 'near'],
    ['[tbhp]', 'near'],
    ['[t]', 'top'],
    ['[H]', 'here'],
    ['[!b]', null],
    ['', null],
  ])('describes the placement %j', (placement, expected) => {
    const text = figure('', placement);
    expect(figurePlacement(text, scanLatex(text)[0] as FigureNode)).toBe(expected);
  });

  it('changes the placement', () => {
    const set = (text: string, choice: 'near' | 'top' | 'here') =>
      change(text, (node, nodes) => setFigurePlacement(text, nodes, node, choice));
    expect(set(figure('', '[!b]'), 'near')).toBe(figure('', '[htbp]'));
    expect(set(figure(''), 'top')).toBe(figure('', '[t]'));
    expect(set(figure('', '[t]'), 'top')).toBe('nothing');
  });

  it('loads the package for "Exactly here" once', () => {
    const document = (settings: string, placement: string) =>
      `\\documentclass{article}\n${settings}\\begin{document}\n${figure('', placement)}\n\\end{document}`;
    const load = '\\usepackage{float}\n';
    for (const settings of ['', load]) {
      const text = document(settings, '[htbp]');
      const after = change(text, (node, nodes) => setFigurePlacement(text, nodes, node, 'here'));
      expect(after).toBe(document(load, '[H]'));
    }
  });

  it('replaces only the path of the image', () => {
    const text = figure('[width=8cm]', '[t]');
    expect(change(text, (node) => setFigureImage(node, 'figures/b.pdf'))).toBe(
      text.replace('a.png', 'figures/b.pdf'),
    );
  });

  it('adds a caption before the label', () => {
    const text = '\\begin{figure}\n  \\includegraphics{a.png}\n  \\label{x}\n\\end{figure}';
    expect(change(text, (node) => addCaption(text, node))).toBe(
      '\\begin{figure}\n  \\includegraphics{a.png}\n  \\caption{|}\n  \\label{x}\n\\end{figure}',
    );
  });

  it.each([
    ['a\n\nFIG\n\nb', 'a\n\n|b'],
    ['a\nFIG\nb', 'a\n|b'],
    ['a\n\n\n\nFIG\n\n\n  b', 'a\n\n  |b'],
    ['FIG\n\nb', '|b'],
    ['a\n\nFIG', 'a\n\n|'],
  ])('deletes the figure from %j', (before, after) => {
    const text = before.replace('FIG', () => figure(''));
    expect(change(text, (node) => removeFigure(text, node))).toBe(after);
  });
});
