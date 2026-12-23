/**
 * Tests where a pasted image goes. "|" marks the cursor.
 */

import { describe, expect, it } from 'vitest';
import { insertFigure } from './figure.ts';
import { scanLatex } from './scanLatex.ts';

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
