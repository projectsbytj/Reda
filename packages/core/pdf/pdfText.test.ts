import { describe, expect, it } from 'vitest';
import { copiedText, findOnPage, rangesOfMatch, readPageText, type TextPiece } from './pdfText.ts';

/** Makes pieces from lines; "|" separates the pieces of a line. */
const pieces = (...lines: string[]): TextPiece[] =>
  lines.flatMap((line) => {
    const parts = line.split('|');
    return parts.map((text, index) => ({ text, endsLine: index === parts.length - 1 }));
  });

/** What is marked for a search: the characters of every match, "|" between pieces. */
const find = (page: TextPiece[], query: string) => {
  const text = readPageText(page);
  return findOnPage(text, query).map((match) =>
    rangesOfMatch(text, match)
      .map(({ piece, from, to }) => page[piece]!.text.slice(from, to))
      .join('|'),
  );
};

describe('findOnPage', () => {
  it.each([
    ['ignores case', ['The Beam bends. BEAM'], 'beam', ['Beam', 'BEAM']],
    ['finds joined letters', ['An eﬃcient ﬂow'], 'efficient flow', ['eﬃcient ﬂow']],
    ['finds a part of joined letters', ['oﬃce'], 'of', ['oﬃ']],
    ['finds words over pieces', ['Second| |mo|ment'], 'second moment', ['Second| |mo|ment']],
    ['finds words over lines', ['the second', 'moment'], 'second moment', ['second|moment']],
    ['finds a split word', ['a charac-', 'teristic'], 'characteristic', ['charac-|teristic']],
    ['finds a real hyphen at a line end', ['well-', 'known'], 'well-known', ['well-|known']],
    ['finds such a word without its hyphen', ['well-', 'known'], 'wellknown', ['well-|known']],
    ['finds a word that is split twice', ['a-', 'b-', 'c'], 'abc', ['a-|b-|c']],
    ['skips empty pieces at a line end', ['charac-', '', 'ter'], 'character', ['charac-|ter']],
    ['needs the hyphen inside a line', ['well-known'], 'wellknown', []],
    ['keeps a dash between words', ['so -', 'then'], 'so - then', ['so -|then']],
    ['finds a soft hyphen', ['charac\u00ad', 'ter'], 'character', ['charac\u00ad|ter']],
    ['finds accents without typing them', ['Café, CAFÉ, cafe'], 'cafe', ['Café', 'CAFÉ', 'cafe']],
    ['finds only accents that are typed', ['Café cafe cafè'], 'café', ['Café']],
    ['finds separate accents', ['Cafe\u0301 x'], 'café x', ['Cafe\u0301 x']],
    ['finds ß', ['Straße'], 'STRASSE', ['Straße']],
    ['finds typographic signs', ['Bernoulli’s 10–20'], "bernoulli's 10-20", ['Bernoulli’s 10–20']],
    ['takes signs as they are', ['f(x) = a.b*'], '(x) = a.b*', ['(x) = a.b*']],
    ['finds letters of formulas', ['𝛼 + 𝑥²'], 'α + x2', ['𝛼 + 𝑥²']],
    ['treats all spaces alike', ['a \u00a0 b'], '  a  b ', ['a \u00a0 b']],
    ['finds nothing for nothing', ['a b'], '  ', []],
  ])('%s', (_name, lines, query, found) => {
    expect(find(pieces(...lines), query)).toEqual(found);
  });

  it('is fast enough for a dense page', () => {
    const page = readPageText(pieces(...Array<string>(200).fill('aaaa '.repeat(20))));
    const started = performance.now();
    expect(findOnPage(page, 'aaaaaaaaab')).toEqual([]);
    expect(findOnPage(page, 'a').length).toBe(16_000);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('copiedText', () => {
  const page = pieces('Contents', '1| |First oﬃce |  |3', '', 'A well-', 'known word');

  it('keeps lines, and puts one space between words', () => {
    expect(copiedText(page)).toBe('Contents\n1 First office 3\nA well-\nknown word');
  });

  it('copies only the selected characters', () => {
    const from = { piece: 0, offset: 3 };
    expect(copiedText(page, from, { piece: 3, offset: 5 })).toBe('tents\n1 First');
    expect(copiedText(page, from, { piece: 0, offset: 5 })).toBe('te');
    expect(copiedText(page, from, { piece: 0, offset: 8 })).toBe('tents');
  });

  it('has nothing for a page without text', () => {
    expect(copiedText([])).toBe('');
  });
});
