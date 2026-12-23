import { describe, expect, it } from 'vitest';
import { insertReference, readReference, referenceTargets, searchTargets } from './references.ts';
import { scanLatex } from './scanLatex.ts';
import { knowDocument, numberDocument } from './targets.ts';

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
