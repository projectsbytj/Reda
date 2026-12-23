/**
 * Tests the BibTeX entries, with facts that doi.org really returned (2026-12-22, shortened).
 */

import { describe, expect, it } from 'vitest';
import { suggestKey, writeBibEntry } from './bibEntry.ts';

const PAPER = {
  type: 'journal-article',
  title: 'Molecular Structure of Nucleic Acids: A Structure for Deoxyribose Nucleic Acid',
  'container-title': 'Nature',
  volume: '171',
  issue: '4356',
  page: '737-738',
  publisher: 'Springer Science and Business Media LLC',
  issued: { 'date-parts': [[1953, 4, 25]] },
  author: [
    { given: 'J. D.', family: 'WATSON' },
    { given: 'F. H. C.', family: 'CRICK' },
  ],
};

describe('writeBibEntry', () => {
  it('writes a paper', () => {
    expect(writeBibEntry(PAPER, 'watson1953', '10.1038/171737a0')).toBe(
      [
        '@article{watson1953,',
        '  author = {Watson, J. D. and Crick, F. H. C.},',
        '  title = {{Molecular Structure of Nucleic Acids: A Structure for Deoxyribose Nucleic Acid}},',
        '  journal = {Nature},',
        '  volume = {171},',
        '  number = {4356},',
        '  pages = {737--738},',
        '  publisher = {Springer Science and Business Media LLC},',
        '  year = {1953},',
        '  doi = {10.1038/171737a0},',
        '}',
        '',
      ].join('\n'),
    );
  });

  it.each([
    ['a conference paper', 'proceedings-article', '2016 IEEE CVPR', '@inproceedings', 'booktitle'],
    ['a book in a series', 'book', 'Use R!', '@book', 'series'],
    ['a chapter with a vague type', 'other', 'Handbook', '@incollection', 'booktitle'],
  ])('writes %s', (_name, type, container, kind, field) => {
    const entry = writeBibEntry({ ...PAPER, type, 'container-title': container }, 'k', '10.1/x');
    expect(entry).toContain(`${kind}{k,`);
    expect(entry).toContain(`  ${field} = {${container}},`);
  });

  it('writes a preprint, a thesis and software', () => {
    const facts = { title: 'T', publisher: 'arXiv', issued: { 'date-parts': [['2017']] } };
    expect(writeBibEntry({ ...facts, type: 'article' }, 'k', 'd')).toBe(
      '@misc{k,\n  title = {{T}},\n  howpublished = {arXiv},\n  year = {2017},\n  doi = {d},\n}\n',
    );
    expect(writeBibEntry({ ...facts, type: 'dissertation' }, 'k', 'd')).toContain(
      '  school = {arXiv},',
    );
  });

  it('keeps organisations and difficult characters intact', () => {
    const entry = writeBibEntry(
      {
        title: ['Heat &amp; <i>mass</i> transfer {at 50% of T<sub>c</sub> &#x2013; a_b'],
        author: [
          { literal: 'Research and Development Group' },
          { given: 'Jan', family: 'Berg', 'non-dropping-particle': 'van den' },
          { affiliation: [] },
          null,
        ],
        'article-number': '061102',
      },
      'k',
      'd',
    );
    expect(entry).toContain('{{Heat \\& mass transfer at 50\\% of Tc – a\\_b}}');
    expect(entry).toContain('author = {{Research and Development Group} and van den Berg, Jan}');
    expect(entry).toContain('pages = {061102}');
  });

  it('survives facts of the wrong kind', () => {
    const facts = { title: { a: 1 }, author: 'x', issued: [], page: null, type: 7 };
    expect(writeBibEntry(facts, 'k', 'd')).toBe('@misc{k,\n  doi = {d},\n}\n');
  });
});

describe('suggestKey', () => {
  it.each([
    ['the first author', PAPER, 'watson1953'],
    ['accents and spaces', { author: [{ family: 'de la Peña', given: 'A' }] }, 'delapena'],
    ['an organisation', { author: [{ family: 'The pandas development team' }] }, 'pandas'],
    ['only a title', { title: 'On the Theory of X', issued: PAPER.issued }, 'theory1953'],
    ['letters that LaTeX keys cannot have', { author: [{ family: '王', given: '伟' }] }, 'source'],
  ])('%s', (_name, facts, key) => {
    expect(suggestKey(facts)).toBe(key);
  });
});
