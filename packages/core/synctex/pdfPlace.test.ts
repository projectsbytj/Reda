/** Tests finding the word of a double-click in the source. */

import { describe, expect, it } from 'vitest';
import { findWord, wordAt } from './pdfPlace.ts';

describe('wordAt', () => {
  it('returns the word and its surroundings', () => {
    expect(wordAt('The large beam.', 6)).toEqual({
      before: 'The ',
      word: 'large',
      after: ' beam.',
    });
    expect(wordAt('a  b', 2)).toBeNull();
  });
});

describe('findWord', () => {
  const text = [
    'Title',
    'The beam is long. The \\textbf{second} beam is short, and the third beam is blue.',
    'Another beam.',
  ].join('\n');
  /** Returns the source from the found word on. */
  const find = (pdf: string, position: number, line = 2) => {
    const found = findWord(text, line, wordAt(pdf, position)!);
    return found === null ? null : text.slice(found, found + 14);
  };

  it('uses the words around it to tell equal words apart', () => {
    expect(find('The beam is long. The second', 5)).toBe('beam is long. ');
    expect(find('The second beam is short,', 12)).toBe('beam is short,');
    expect(find('and the third beam is blue.', 15)).toBe('beam is blue.\n');
  });

  it('also looks at the lines around it, but not further', () => {
    expect(find('Another beam.', 2)).toBe('Another beam.');
    expect(find('Missing', 2)).toBeNull();
    expect(findWord(`Word\n\n\n\nx`, 5, { before: '', word: 'Word', after: '' })).toBeNull();
  });

  it('finds the place of a word that has changed since', () => {
    expect(find('beam is long. The zweite beam is short, and', 20)).toBe('second} beam i');
    expect(find('the thi- beam is blue.', 5)).toBe('third beam is ');
  });

  it('finds words with joined letters', () => {
    expect(findWord('The final one', 1, { before: '', word: 'ﬁnal', after: '' })).toBe(4);
  });
});
