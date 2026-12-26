import { describe, expect, it } from 'vitest';
import {
  insertReference,
  readReference,
  referenceTargets,
  searchTargets,
  targetLabel,
} from './references.ts';
import { scanLatex } from './scanLatex.ts';
import { knowDocument, numberDocument, targetTitle } from './targets.ts';

const BODY = `\\documentclass{article}
\\begin{document}
See | here.
\\section{Größe of the test}
\\begin{equation}
  a = b
\\end{equation}
\\begin{figure}
  \\includegraphics{a}
  \\caption{A bent beam}
  \\label{fig:beam}
\\end{figure}
\\end{document}`;

function targetsOf(text: string) {
  const known = knowDocument({
    rootFile: 'main.tex',
    sources: [{ file: 'main.tex', text }],
    labels: {},
    citations: {},
    bibliography: [],
  });
  return referenceTargets(numberDocument(known, 'main.tex', text), 'main.tex');
}

/** Inserts a reference at "|" and marks the new cursor with "|". */
function insert(before: string, index: number, hasEqref = true) {
  const marked = BODY.replace('See |', before);
  const at = marked.indexOf('|');
  const text = marked.replace('|', '');
  const target = targetsOf(text)[index]!;
  const edit = insertReference(text, { from: at, to: at }, target, () => false, hasEqref);
  let result = text;
  for (const { from, to, insert: code } of edit.changes.toReversed()) {
    result = result.slice(0, from) + code + result.slice(to);
  }
  return `${result.slice(0, edit.cursor)}|${result.slice(edit.cursor)}`;
}

describe('insertReference', () => {
  it.each([
    ['See |', 'See Figure~\\ref{fig:beam}| here.'],
    ['See|', 'See Figure~\\ref{fig:beam}| here.'],
    ['See fig. |', 'See fig.~\\ref{fig:beam}| here.'],
    ['See Figure|', 'See Figure~\\ref{fig:beam}| here.'],
    ['Config |', 'Config Figure~\\ref{fig:beam}| here.'],
  ])('writes the word only once: %s', (before, expected) => {
    expect(insert(before, 2)).toContain(`\n${expected}\n`);
  });

  it('adds a label to a target without one', () => {
    const heading = insert('See |', 0);
    expect(heading).toContain('See Section~\\ref{sec:grosse-of-the-test}| here.');
    expect(heading).toContain('test}\\label{sec:grosse-of-the-test}\n');
    const equation = insert('See |', 1);
    expect(equation).toContain('See Equation~\\eqref{eq:1}| here.');
    expect(equation).toContain('\\begin{equation}\\label{eq:1}\n  a = b');
    expect(insert('See |', 1, false)).toContain('Equation~(\\ref{eq:1})|');
  });

  it('refers to a part of a figure, and names its label after the figure', () => {
    const part = (caption: string) =>
      `  \\begin{subfigure}{4cm}\\includegraphics{a}\\caption{${caption}}\\end{subfigure}\n`;
    const text = BODY.replace('|', '').replace(
      '  \\includegraphics{a}\n',
      part('') + part('From above'),
    );
    const targets = targetsOf(text);
    const place = { from: text.indexOf(' here'), to: text.indexOf(' here') };
    const write = (index: number, isUsed: (label: string) => boolean = () => false) =>
      insertReference(text, place, targets[index]!, isUsed, true).changes.map(
        ({ insert: code }) => code,
      );
    expect(targets.slice(2).map(targetLabel)).toEqual(['Figure 1', 'Figure 1a', 'Figure 1b']);
    expect(targetTitle(targets[3]!)).toBe('Part of: A bent beam');
    expect(write(3)).toEqual(['Figure~\\ref{fig:beam-a}', '\\label{fig:beam-a}']);
    expect(write(4)).toEqual(['Figure~\\ref{fig:from-above}', '\\label{fig:from-above}']);
    expect(write(3, (label) => label === 'fig:beam-a')[1]).toBe('\\label{fig:1}');
    expect(searchTargets(targets, '1b')).toEqual([targets[4]]);
  });

  it('keeps the cursor when the label is added before it', () => {
    const text = '\\section{One}\nSee ';
    const target = { ...targetsOf(BODY)[0]!, labelAt: 13 };
    const place = { from: text.length, to: text.length };
    const { changes, cursor } = insertReference(text, place, target, () => false, true);
    const added = changes.reduce((sum, change) => sum + change.insert.length, text.length);
    expect(changes.map(({ from }) => from)).toEqual([13, text.length]);
    expect(cursor).toBe(added);
  });
});

it('searches by number, caption and label', () => {
  const targets = targetsOf(BODY);
  const titles = (query: string) => searchTargets(targets, query).map(({ kind }) => kind);
  expect(titles('figure 1')).toEqual(['figure']);
  expect(titles('BEAM')).toEqual(['figure']);
  // Accents make no difference, because not every keyboard has them.
  expect(titles('grosse')).toEqual([]);
  expect(titles('große')).toEqual(['heading']);
  expect(titles('größe')).toEqual(['heading']);
  expect(titles('')).toHaveLength(3);
});

it('reads references', () => {
  const text = 'a \\cref{fig:a, fig:b} \\label{x}';
  const nodes = scanLatex(text);
  expect(readReference(text, nodes[0]!)).toEqual({
    command: 'cref',
    labels: ['fig:a', 'fig:b'],
    argument: { from: 8, to: 20 },
  });
  expect(readReference(text, nodes[1]!)).toBeNull();
});
