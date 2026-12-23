import { describe, expect, it } from 'vitest';
import { readBibitems, readBibliography } from './readBibliography.ts';

describe('readBibliography', () => {
  it('reads values in braces, in quotes and without either', () => {
    const text = `% A list
@string{nature = "Nature"}
@article{watson1953,
  author = {Watson, J. D. and Crick, F. H. C.},
  title  = {Molecular Structure of {Nucleic} Acids: 50\\% more},
  journal = nature,
  year = 1953
}
@book{knuth, title = "The {\\"T}eXbook", author="Knuth, D.", date={1984-01-02}}
@misc{broken, title = {never closed
@online{last, editor={A}, title={B}}`;
    expect(readBibliography(text)).toEqual([
      {
        key: 'watson1953',
        author: 'Watson, J. D.; Crick, F. H. C.',
        title: 'Molecular Structure of Nucleic Acids: 50% more',
        year: '1953',
      },
      { key: 'knuth', author: 'Knuth, D.', title: 'The T̈eXbook', year: '1984' },
      { key: 'broken', author: '', title: '', year: '' },
      { key: 'last', author: 'A', title: 'B', year: '' },
    ]);
  });

  it('reads a list that is written by hand', () => {
    const text =
      '\\begin{thebibliography}{9}\n\\bibitem{a} Author A, \\emph{Title}.\n\\bibitem[X]{b} Other\n\\end{thebibliography}\nEnd';
    expect(readBibitems(text)).toMatchObject([
      { key: 'a', title: 'Author A, Title.' },
      { key: 'b', title: 'Other' },
    ]);
  });
});
