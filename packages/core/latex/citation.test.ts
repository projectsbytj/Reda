/**
 * Tests how a pasted DOI becomes a citation. "DOI" marks where it was pasted.
 */

import { describe, expect, it } from 'vitest';
import { citationPlace, insertCitation } from './citation.ts';
import { scanLatex } from './scanLatex.ts';

function cite(text: string, cursor = text.indexOf('DOI') + 3) {
  const from = text.indexOf('DOI');
  const nodes = scanLatex(text);
  const bibliography = { name: 'references', style: 'plain' };
  const range = { from, to: from + 3 };
  const edit = insertCitation(text, nodes, range, 'a1', bibliography, cursor);
  let result = text;
  for (const { from, to, insert } of edit.changes.toReversed()) {
    result = result.slice(0, from) + insert + result.slice(to);
  }
  return { result, cursor: edit.cursor! };
}

describe('insertCitation', () => {
  it.each([
    ['See DOI.', 'See \\cite{a1}.'],
    ['\\textbf{See DOI}', '\\textbf{See \\cite{a1}}'],
    ['\\cite{DOI}', '\\cite{a1}'],
    ['\\citep[p.~3]{b,DOI}', '\\citep[p.~3]{b,a1}'],
    ['\\cite{bDOIc}', '\\cite{b,a1,c}'],
  ])('%s', (before, after) => {
    expect(cite(before).result).toBe(after);
  });

  it('adds the list of references to the end of the document', () => {
    const start = '\\documentclass{article}\n\\begin{document}\n';
    const list = '\\bibliographystyle{plain}\n\\bibliography{references}\n\\end{document}\n';
    expect(cite(`${start}DOI\n\\end{document}\n`).result).toBe(`${start}\\cite{a1}\n\n${list}`);
    expect(cite(`${start}DOI\n\n\\end{document}\n`).result).toBe(`${start}\\cite{a1}\n\n${list}`);
  });

  it('leaves the cursor where the user is typing', () => {
    expect(cite('ab DOI cd').cursor).toBe('ab \\cite{a1}'.length);
    expect(cite('ab DOI cd', 1).cursor).toBe(1);
    expect(cite('ab DOI cd', 9).cursor).toBe('ab \\cite{a1} cd'.length);
  });
});

describe('citationPlace', () => {
  it.each([
    ['Text |', 'text'],
    ['\\section{A|}', 'text'],
    ['\\cite{|}', 'cite'],
    ['\\citep[see][p. 2]{a,|b}', 'cite'],
    ['\\citep[p. |2]{a}', 'code'],
    ['\\href{|}{x}', 'code'],
    ['$a|$', 'code'],
    ['% note|', 'code'],
    ['\\documentclass{article}|\n\\begin{document}\n\\end{document}', 'code'],
  ])('%s', (marked, place) => {
    const text = marked.replace('|', '');
    expect(citationPlace(text, scanLatex(text), marked.indexOf('|'))).toBe(place);
  });
});
