/**
 * Tests which parts of a text the visual view recognises.
 */

import { describe, expect, it } from 'vitest';
import { scanLatex } from './scanLatex.ts';

/** Describes the parts in short: kind, text and label. */
function scan(text: string): string[] {
  return scanLatex(text).map((node) => {
    const code = text.slice(node.from, node.to);
    if (node.kind === 'symbol') return `symbol ${code} = ${node.text}`;
    if (node.kind === 'chip') return `chip ${node.label}`;
    if (node.kind === 'math') return `math ${text.slice(node.body.from, node.body.to).trim()}`;
    if (node.kind === 'list') return `${node.name} ${node.depth}: ${node.items.length} items`;
    if (node.kind === 'style') return `${node.style} ${text.slice(node.inner.from, node.inner.to)}`;
    if (node.kind === 'heading')
      return `h${node.level} ${text.slice(node.inner.from, node.inner.to)}`;
    return `${node.kind} ${code}`;
  });
}

describe('scanLatex', () => {
  it('finds headings and nested formatting', () => {
    expect(scan('\\section*{One \\textbf{two \\emph{three}}}')).toEqual([
      'h1 One \\textbf{two \\emph{three}}',
      'bold two \\emph{three}',
      'italic three',
    ]);
  });

  it('finds formulas in every notation, but not escaped dollars', () => {
    expect(scan('$a$ \\(b\\) \\[c\\] $$d$$ costs 5\\$')).toEqual([
      'math a',
      'math b',
      'math c',
      'math d',
      'symbol \\$ = $',
    ]);
    expect(scan('\\begin{align*}x &= 1 \\\\ y &= 2\\end{align*}')).toEqual([
      'math x &= 1 \\\\ y &= 2',
    ]);
    expect(scan('a $ b\n\nc $ d')).toEqual([]);
  });

  it('finds nested lists', () => {
    const list =
      '\\begin{itemize}\\item a\\begin{enumerate}\\item b\\item c\\end{enumerate}\\end{itemize}';
    expect(scan(list)).toEqual(['itemize 1: 1 items', 'enumerate 2: 2 items']);
  });

  it('shows everything unknown as a chip', () => {
    expect(scan('\\foo[a]{b{c}} \\begin{tikzpicture}\\draw $x$;\\end{tikzpicture}')).toEqual([
      'chip \\foo',
      'chip TikZ drawing',
    ]);
    expect(scan('\\cite{a,b} \\ref{fig:x} \\verb|$%|')).toEqual([
      'chip [a, b]',
      'chip fig:x',
      'chip $%',
    ]);
    expect(
      scan('\\begin{figure}\n% \\caption{no}\n\\caption[short]{A \\textbf{beam}}\\end{figure}'),
    ).toEqual(['chip Figure: A \\textbf{beam}']);
  });

  it('does not look inside comments and code listings', () => {
    expect(scan('a % \\textbf{b}\nc')).toEqual(['comment % \\textbf{b}']);
    expect(scan('\\begin{verbatim}\\end{x} % $\\end{verbatim}')).toEqual(['chip Code']);
  });

  it('keeps the settings before and after the document apart', () => {
    const text = '\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\nnotes';
    expect(scanLatex(text)).toEqual([
      { kind: 'frame', part: 'start', from: 0, to: text.indexOf('\nHi') },
      { kind: 'frame', part: 'end', from: text.indexOf('\\end'), to: text.length },
    ]);
  });

  it('survives unfinished code', () => {
    expect(scan('\\textbf{a')).toEqual(['chip \\textbf']);
    expect(scan('\\begin{itemize}\\item a')).toEqual(['chip \\begin{itemize}', 'chip \\item']);
    for (const text of [
      '\\',
      '$',
      '\\(',
      '\\begin',
      '\\begin{',
      '{',
      '}',
      '\\end{x}',
      '\\"',
      '\\item[',
    ]) {
      expect(() => scanLatex(text)).not.toThrow();
    }
  });

  it('shows accents and special characters', () => {
    expect(scan('\\"{o} \\aa{} 50\\% a--b')).toEqual([
      'symbol \\"{o} = ö',
      'symbol \\aa{} = å',
      'symbol \\% = %',
      'symbol -- = –',
    ]);
  });
});
