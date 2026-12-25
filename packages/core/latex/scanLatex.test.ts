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

  describe('figures', () => {
    const figure = (body: string, options = '') =>
      `\\begin{figure}${options}\n${body}\n\\end{figure}`;
    const image = '\\includegraphics[width=0.8\\linewidth]{figures/beam.png}';

    it('finds the picture, the placement and the caption', () => {
      const text = `a\n\n${figure(`\\centering\n${image}\n\\caption[b]{A \\textbf{beam}}\n\\label{x}`, '[t]')}\n`;
      const [node, inside] = scanLatex(text);
      if (node?.kind !== 'figure') throw new Error('not a figure');
      const code = ({ from, to }: { from: number; to: number }) => text.slice(from, to);
      expect(code(node.placement)).toBe('[t]');
      expect(code(node.image)).toBe(image);
      expect(code(node.image.path)).toBe('figures/beam.png');
      expect(node.image.options).toMatchObject([{ key: 'width', value: '0.8\\linewidth' }]);
      expect(code(node.caption!)).toBe('A \\textbf{beam}');
      expect(node).toMatchObject({ isCentered: true, isWide: false });
      // The caption is normal text, with formatting of its own.
      expect(inside).toMatchObject({ kind: 'style', style: 'bold' });
    });

    it('leaves out line breaks at the edges of the caption, but no typed spaces', () => {
      const caption = (code: string) => {
        const text = figure(`${image}\\caption{${code}}`);
        const [node] = scanLatex(text);
        return node?.kind === 'figure' && text.slice(node.caption!.from, node.caption!.to);
      };
      expect(caption('\n  A\n  beam\n')).toBe('A\n  beam');
      expect(caption(' A beam ')).toBe(' A beam ');
      expect(caption('\n')).toBe('');
    });

    it.each([
      ['no caption', image],
      ['a caption above', `\\caption{A}${image}`],
      ['no options', '\\includegraphics{beam}'],
      ['options with spaces', '\\includegraphics[ width = 5cm , keepaspectratio, ]{my beam.png}'],
      ['a label in the caption', `${image}\\caption{A 50\\% \\label{x}}`],
    ])('shows a figure with %s', (_name, body) => {
      expect(scanLatex(figure(body))[0]?.kind).toBe('figure');
      expect(scanLatex(figure(body).replaceAll('figure}', 'figure*}'))[0]).toMatchObject({
        isWide: true,
      });
    });

    it.each([
      ['no image', '\\caption{A}'],
      ['two images', image + image],
      ['two captions', `${image}\\caption{A}\\caption{B}`],
      ['a comment', `${image} % note`],
      ['a comment in the caption', `${image}\\caption{A % note\n}`],
      ['an empty line in the caption', `${image}\\caption{A\n\nB}`],
      ['an equation of its own in the caption', `${image}\\caption{A \\[x\\]}`],
      ['other code', `${image}\\vspace{1cm}`],
      ['text', `${image} Text`],
      ['subfigures', `\\begin{subfigure}{5cm}${image}\\end{subfigure}`],
      ['a drawing', '\\begin{tikzpicture}\\end{tikzpicture}'],
      ['a cropped image', '\\includegraphics[trim=1 2 3 4,clip]{a.png}'],
      ['a cropped image, with a star', '\\includegraphics*[1,1][2,2]{a.png}'],
      ['a turned image', '\\includegraphics[width=5cm,angle=90]{a.png}'],
      ['a page of a PDF', '\\includegraphics[page=2]{a.pdf}'],
      ['a stretched image', '\\includegraphics[width=5cm,height=1cm]{a.png}'],
      ['a file name with a command', '\\includegraphics{\\folder/a.png}'],
      ['an unfinished caption', `${image}\\caption{A`],
    ])('keeps a box for a figure with %s', (_name, body) => {
      const [node] = scanLatex(figure(body));
      expect(node).toMatchObject({ kind: 'chip', from: 0, to: figure(body).length });
    });

    it('keeps a box when there is something else on its lines', () => {
      expect(scanLatex(`a ${figure(image)}`)[0]?.kind).toBe('chip');
      expect(scanLatex(`${figure(image)} a`)[0]?.kind).toBe('chip');
    });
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

  it('shows accents whose command is a letter', () => {
    expect(scan('\\v{c} \\H{o} \\c{s}')).toEqual([
      'symbol \\v{c} = č',
      'symbol \\H{o} = ő',
      'symbol \\c{s} = ş',
    ]);
  });

  it('hides the braces that protect a bracket, and shows raised text', () => {
    expect(scan('\\\\ {[}a] {*} 1\\textsuperscript{st}')).toEqual([
      'symbol \\\\ = ↵',
      'symbol {[} = [',
      'symbol {*} = *',
      'raised st',
    ]);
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
