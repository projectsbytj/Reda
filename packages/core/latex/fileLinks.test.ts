import { describe, expect, it } from 'vitest';
import { applyTextChanges, findFileLinks, removeLink, renameLink } from './fileLinks.ts';

const names = (text: string) => findFileLinks(text).map(({ command, name }) => [command, name]);

describe('findFileLinks', () => {
  it('finds every command that names a file', () => {
    expect(
      names(
        String.raw`% !TEX root = ../main.tex
\documentclass{thesis}
\usepackage[x]{mine, siunitx}
\includeonly{a,b}
\addbibresource{refs.bib}
\input{ chapters/one } \include{two.tex} \subfile{three}
\input four
\input "five six"
\bibliography{refs,more}`,
      ),
    ).toEqual([
      ['root', '../main.tex'],
      ['documentclass', 'thesis'],
      ['usepackage', 'mine'],
      ['usepackage', 'siunitx'],
      ['includeonly', 'a'],
      ['includeonly', 'b'],
      ['addbibresource', 'refs.bib'],
      ['input', 'chapters/one'],
      ['include', 'two.tex'],
      ['subfile', 'three'],
      ['input', 'four'],
      ['input', 'five six'],
      ['bibliography', 'refs'],
      ['bibliography', 'more'],
    ]);
    expect(names('\\documentclass[../main]{subfiles}')).toContainEqual(['subfiles', '../main']);
  });

  it('leaves out comments, listings, definitions and names that only LaTeX knows', () => {
    expect(
      names(
        String.raw`% \input{a}
\verb|\input{b}|
\begin{verbatim}
\input{c}
\end{verbatim}
\newcommand{\part}[1]{\input{#1}}
\input{\jobname-x}
\input{}`,
      ),
    ).toEqual([]);
  });
});

describe('renameLink', () => {
  const rename = (text: string, newName = 'beams.tex') =>
    applyTextChanges(
      text,
      findFileLinks(text).map((link) => renameLink(text, link, 'one.tex', newName)),
    );

  it.each([
    ['\\input{./chapters/one}', '\\input{./chapters/beams}'],
    ['\\include{ one.tex }', '\\include{ beams.tex }'],
    ['\\input one\n', '\\input beams\n'],
    ['% !TEX root = ../one.tex\r\nText', '% !TEX root = ../beams.tex\r\nText'],
    ['\\includeonly{one}', '\\includeonly{beams}'],
  ])('changes only the name in %s', (text, expected) => {
    expect(rename(text)).toBe(expected);
  });

  it('writes quotes where a space would end the name', () => {
    expect(rename('\\input ch/one x', 'two words.tex')).toBe('\\input "ch/two words" x');
    expect(rename('\\input{one}', 'two words.tex')).toBe('\\input{two words}');
  });
});

describe('removeLink', () => {
  const remove = (text: string, name: string) => {
    const link = findFileLinks(text).find((other) => other.name === name)!;
    const change = removeLink(text, link);
    return change && applyTextChanges(text, [change]);
  };

  it('removes the line, or only the command if there is more on it', () => {
    expect(remove('A\r\n  \\input{one}  \r\nB', 'one')).toBe('A\r\nB');
    expect(remove('A \\input{one} B', 'one')).toBe('A  B');
    expect(remove('A\n\\input{one}', 'one')).toBe('A\n');
  });

  it('removes one name from a list', () => {
    expect(remove('\\bibliography{a,b,c}', 'a')).toBe('\\bibliography{b,c}');
    expect(remove('\\bibliography{a, b}', 'b')).toBe('\\bibliography{a}');
  });

  it('never removes the class of a document', () => {
    expect(remove('\\documentclass{mine}', 'mine')).toBeNull();
  });
});
